package com.piyush.monarch

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt
import kotlin.reflect.KClass

object HealthConnectBridge {

    private val IST_ZONE: ZoneId = ZoneId.of("Asia/Kolkata")
    private val EPOCH_START_DATE: LocalDate = LocalDate.of(2026, 11, 30)

    private val STEPS_PERMISSION = HealthPermission.getReadPermission(StepsRecord::class)
    private val WEIGHT_PERMISSION = HealthPermission.getReadPermission(WeightRecord::class)
    private val BODY_FAT_PERMISSION = HealthPermission.getReadPermission(BodyFatRecord::class)
    private val SLEEP_PERMISSION = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private val EXERCISE_PERMISSION = HealthPermission.getReadPermission(ExerciseSessionRecord::class)

    val REQUIRED_PERMISSIONS: Set<String> = setOf(
        STEPS_PERMISSION,
        WEIGHT_PERMISSION,
        BODY_FAT_PERMISSION,
        SLEEP_PERMISSION,
        EXERCISE_PERMISSION,
    )

    private data class TimestampedValue(
        val time: Instant,
        val value: Double,
    )

    private data class MappedSport(
        val sportType: String,
        val kind: String,
        val label: String,
    )

    fun getSdkStatusLabel(context: Context): String {
        return try {
            when (HealthConnectClient.getSdkStatus(context)) {
                HealthConnectClient.SDK_AVAILABLE -> "available"
                HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
                else -> "unavailable"
            }
        } catch (_: Exception) {
            "unavailable"
        }
    }

    fun getStatus(context: Context): JSONObject {
        val requiredCount = REQUIRED_PERMISSIONS.size
        val sdkStatus = getSdkStatusLabel(context)
        val available = sdkStatus == "available"
        if (!available) {
            return JSONObject().apply {
                put("sdkStatus", sdkStatus)
                put("available", false)
                put("allGranted", false)
                put("grantedCount", 0)
                put("requiredCount", requiredCount)
            }
        }

        return try {
            val client = HealthConnectClient.getOrCreate(context)
            val granted = runBlocking {
                withTimeoutOrNull(3000L) {
                    client.permissionController.getGrantedPermissions()
                }
            } ?: emptySet()
            val grantedCount = REQUIRED_PERMISSIONS.count { it in granted }
            JSONObject().apply {
                put("sdkStatus", sdkStatus)
                put("available", true)
                put("allGranted", grantedCount >= requiredCount)
                put("grantedCount", grantedCount)
                put("requiredCount", requiredCount)
            }
        } catch (_: Exception) {
            JSONObject().apply {
                put("sdkStatus", sdkStatus)
                put("available", true)
                put("allGranted", false)
                put("grantedCount", 0)
                put("requiredCount", requiredCount)
            }
        }
    }

    suspend fun syncRecentDays(context: Context, daysBack: Int = 14): JSONObject {
        val sdkStatus = getSdkStatusLabel(context)
        if (sdkStatus != "available") {
            return JSONObject().apply {
                put("ok", false)
                put("sdkStatus", sdkStatus)
                put("error", "Health Connect is not available ($sdkStatus).")
            }
        }

        return try {
            val client = HealthConnectClient.getOrCreate(context)
            val granted = client.permissionController.getGrantedPermissions()

            val clampedDays = daysBack.coerceIn(1, 30)
            val today = LocalDate.now(IST_ZONE)
            val rawStart = today.minusDays((clampedDays - 1).toLong())
            val startDate = if (rawStart.isBefore(EPOCH_START_DATE)) EPOCH_START_DATE else rawStart

            val dates = mutableListOf<LocalDate>()
            var cursor = startDate
            while (!cursor.isAfter(today)) {
                dates.add(cursor)
                cursor = cursor.plusDays(1)
            }

            if (dates.isEmpty()) {
                return JSONObject().apply {
                    put("ok", true)
                    put("syncedAt", Instant.now().toString())
                    put("days", JSONArray())
                }
            }

            val windowStart = startDate.atStartOfDay(IST_ZONE).toInstant()
            val windowEnd = today.plusDays(1).atStartOfDay(IST_ZONE).toInstant()

            // 1. Steps: aggregated per IST calendar day so Watch + Phone are deduplicated by HC
            val stepsByDate = mutableMapOf<LocalDate, Int>()
            if (STEPS_PERMISSION in granted) {
                for (date in dates) {
                    val dayStart = date.atStartOfDay(IST_ZONE).toInstant()
                    val dayEnd = date.plusDays(1).atStartOfDay(IST_ZONE).toInstant()
                    val agg = client.aggregate(
                        AggregateRequest(
                            metrics = setOf(StepsRecord.COUNT_TOTAL),
                            timeRangeFilter = TimeRangeFilter.between(dayStart, dayEnd),
                        )
                    )
                    val total = (agg[StepsRecord.COUNT_TOTAL] ?: 0L).toInt().coerceAtLeast(0)
                    stepsByDate[date] = total
                }
            }

            // 2. Weight: keep latest reading per IST date where weight >= 40.0 kg
            val weightByDate = mutableMapOf<LocalDate, TimestampedValue>()
            if (WEIGHT_PERMISSION in granted) {
                val records = readAllRecords(client, WeightRecord::class, windowStart, windowEnd)
                for (rec in records) {
                    val kg = rec.weight.inKilograms
                    if (kg < 40.0) continue
                    val dt = rec.time.atZone(IST_ZONE).toLocalDate()
                    if (dt.isBefore(startDate) || dt.isAfter(today)) continue
                    val prev = weightByDate[dt]
                    if (prev == null || rec.time.isAfter(prev.time)) {
                        weightByDate[dt] = TimestampedValue(rec.time, round2(kg))
                    }
                }
            }

            // 3. Body Fat: keep latest reading per IST date
            val bodyFatByDate = mutableMapOf<LocalDate, TimestampedValue>()
            if (BODY_FAT_PERMISSION in granted) {
                val records = readAllRecords(client, BodyFatRecord::class, windowStart, windowEnd)
                for (rec in records) {
                    val pct = rec.percentage.value
                    if (pct <= 0.0 || pct > 100.0) continue
                    val dt = rec.time.atZone(IST_ZONE).toLocalDate()
                    if (dt.isBefore(startDate) || dt.isAfter(today)) continue
                    val prev = bodyFatByDate[dt]
                    if (prev == null || rec.time.isAfter(prev.time)) {
                        bodyFatByDate[dt] = TimestampedValue(rec.time, round2(pct))
                    }
                }
            }

            // 4. Sleep: read from startDate - 1 day, attribute minutes to wake IST date
            val sleepMinutesByDate = mutableMapOf<LocalDate, Long>()
            if (SLEEP_PERMISSION in granted) {
                val sleepWindowStart = startDate.minusDays(1).atStartOfDay(IST_ZONE).toInstant()
                val records = readAllRecords(client, SleepSessionRecord::class, sleepWindowStart, windowEnd)
                for (rec in records) {
                    val minutes = Duration.between(rec.startTime, rec.endTime).toMinutes()
                    if (minutes <= 0L) continue
                    val wakeDate = rec.endTime.atZone(IST_ZONE).toLocalDate()
                    if (wakeDate.isBefore(startDate) || wakeDate.isAfter(today)) continue
                    sleepMinutesByDate[wakeDate] = (sleepMinutesByDate[wakeDate] ?: 0L) + minutes
                }
            }

            // 5. ExerciseSessions: skip strength/weightlifting and walks < 25m; map to Monarch schema
            val sportsByDate = mutableMapOf<LocalDate, MutableList<JSONObject>>()
            val swimMinByDate = mutableMapOf<LocalDate, Int>()
            if (EXERCISE_PERMISSION in granted) {
                val records = readAllRecords(client, ExerciseSessionRecord::class, windowStart, windowEnd)
                for (rec in records.sortedBy { it.startTime }) {
                    val durationMin = Duration.between(rec.startTime, rec.endTime)
                        .toMinutes()
                        .toInt()
                        .coerceAtLeast(0)
                    if (durationMin <= 0) continue

                    val mapped = classifyExercise(rec, durationMin) ?: continue
                    val dt = rec.startTime.atZone(IST_ZONE).toLocalDate()
                    if (dt.isBefore(startDate) || dt.isAfter(today)) continue

                    val rawId = rec.metadata.id.takeIf { it.isNotBlank() }
                        ?: "${rec.startTime.toEpochMilli()}_$durationMin"
                    val startIso = rec.startTime
                        .atZone(IST_ZONE)
                        .format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)

                    val sportObj = JSONObject().apply {
                        put("id", "hc_$rawId")
                        put("kind", mapped.kind)
                        put("label", mapped.label)
                        put("durationMin", durationMin)
                        put("startIso", startIso)
                    }

                    sportsByDate.getOrPut(dt) { mutableListOf() }.add(sportObj)
                    if (mapped.sportType == "swimming") {
                        swimMinByDate[dt] = (swimMinByDate[dt] ?: 0) + durationMin
                    }
                }
            }

            val daysArray = JSONArray()
            for (date in dates) {
                val dateKey = date.toString()
                val stepsVal = stepsByDate[date]
                val weightVal = weightByDate[date]?.value
                val bodyFatVal = bodyFatByDate[date]?.value
                val sleepMin = sleepMinutesByDate[date]
                val sleepHoursVal = if (sleepMin != null && sleepMin > 0L) {
                    round2(sleepMin / 60.0)
                } else {
                    null
                }
                val swimSportMinVal = swimMinByDate[date] ?: 0
                val sportsArr = JSONArray()
                sportsByDate[date]?.forEach { sportsArr.put(it) }

                daysArray.put(
                    JSONObject().apply {
                        put("date", dateKey)
                        put("steps", stepsVal ?: JSONObject.NULL)
                        put("weightKg", weightVal ?: JSONObject.NULL)
                        put("bodyFatPct", bodyFatVal ?: JSONObject.NULL)
                        put("sleepHours", sleepHoursVal ?: JSONObject.NULL)
                        put("swimSportMin", swimSportMinVal)
                        put("sports", sportsArr)
                    }
                )
            }

            JSONObject().apply {
                put("ok", true)
                put("syncedAt", Instant.now().toString())
                put("days", daysArray)
            }
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("error", e.message ?: "Health Connect sync failed.")
            }
        }
    }

    private suspend fun <T : Record> readAllRecords(
        client: HealthConnectClient,
        recordType: KClass<T>,
        start: Instant,
        end: Instant,
    ): List<T> {
        val out = mutableListOf<T>()
        var pageToken: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = recordType,
                    timeRangeFilter = TimeRangeFilter.between(start, end),
                    pageToken = pageToken,
                )
            )
            out.addAll(response.records)
            pageToken = response.pageToken
        } while (pageToken != null)
        return out
    }

    private fun classifyExercise(record: ExerciseSessionRecord, durationMin: Int): MappedSport? {
        val cleanTitle = record.title?.trim().orEmpty()
        val titleLower = cleanTitle.lowercase()

        val sportType = when (record.exerciseType) {
            ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
            ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> return null
            ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON -> "badminton"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING,
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "cycling"
            ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking"
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING,
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running"
            ExerciseSessionRecord.EXERCISE_TYPE_SQUASH -> "squash"
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER,
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL -> "swimming"
            ExerciseSessionRecord.EXERCISE_TYPE_TABLE_TENNIS -> "table_tennis"
            ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "tennis"
            ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
            else -> {
                when {
                    titleLower.contains("strength") ||
                        titleLower.contains("weight") ||
                        titleLower.contains("lift") -> return null
                    titleLower.contains("badminton") -> "badminton"
                    titleLower.contains("swim") || titleLower.contains("pool") -> "swimming"
                    titleLower.contains("run") ||
                        titleLower.contains("jog") ||
                        titleLower.contains("treadmill") -> "running"
                    titleLower.contains("walk") -> "walking"
                    titleLower.contains("hik") || titleLower.contains("trek") -> "hiking"
                    titleLower.contains("cycl") || titleLower.contains("bik") -> "cycling"
                    else -> return null
                }
            }
        }

        if (sportType == "walking" && durationMin < 25) {
            return null
        }

        val (kind, fallbackLabel) = when (sportType) {
            "badminton" -> {
                val k = if (durationMin >= 90) "badminton_2h" else "badminton_1h"
                val l = if (durationMin >= 90) "Sun 2h Badminton" else "1h Badminton"
                k to l
            }
            "swimming" -> "cg_swim" to "Swimming (${durationMin}m)"
            "running" -> "zone2_jog" to "Running (${durationMin}m)"
            "cycling" -> "zone2_jog" to "Cycling (${durationMin}m)"
            "hiking" -> "sunrise_trek" to "Hill Trek (${durationMin}m)"
            "walking" -> "brisk_walk" to "Brisk Walk (${durationMin}m)"
            "squash" -> {
                val k = if (durationMin >= 90) "badminton_2h" else "badminton_1h"
                k to "Squash (${durationMin}m)"
            }
            "table_tennis" -> {
                val k = if (durationMin >= 90) "badminton_2h" else "badminton_1h"
                k to "Table Tennis (${durationMin}m)"
            }
            "tennis" -> {
                val k = if (durationMin >= 90) "badminton_2h" else "badminton_1h"
                k to "Tennis (${durationMin}m)"
            }
            else -> return null
        }

        val label = if (cleanTitle.isNotEmpty()) cleanTitle else fallbackLabel
        return MappedSport(sportType = sportType, kind = kind, label = label)
    }

    private fun round2(value: Double): Double {
        return (value * 100.0).roundToInt() / 100.0
    }
}
