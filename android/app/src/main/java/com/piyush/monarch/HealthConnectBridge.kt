package com.piyush.monarch

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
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
    private val RESTING_HR_PERMISSION = HealthPermission.getReadPermission(RestingHeartRateRecord::class)
    private val HEART_RATE_PERMISSION = HealthPermission.getReadPermission(HeartRateRecord::class)

    val REQUIRED_PERMISSIONS: Set<String> = setOf(
        STEPS_PERMISSION,
        WEIGHT_PERMISSION,
        BODY_FAT_PERMISSION,
        SLEEP_PERMISSION,
        EXERCISE_PERMISSION,
        RESTING_HR_PERMISSION,
        HEART_RATE_PERMISSION,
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

    private data class IntervalMs(
        val start: Long,
        val end: Long,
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
                put("error", "Health Connect unavailable ($sdkStatus)")
            }
        }

        return try {
            val client = HealthConnectClient.getOrCreate(context)
            val granted = client.permissionController.getGrantedPermissions()
            if (REQUIRED_PERMISSIONS.none { it in granted }) {
                return JSONObject().apply {
                    put("ok", false)
                    put("sdkStatus", sdkStatus)
                    put("error", "Health Connect permissions not granted.")
                }
            }

            val safeDays = daysBack.coerceIn(1, 30)
            val today = LocalDate.now(IST_ZONE)
            val rawStart = today.minusDays((safeDays - 1).toLong())
            val startDate = if (rawStart.isBefore(EPOCH_START_DATE)) EPOCH_START_DATE else rawStart

            val dates = mutableListOf<LocalDate>()
            var cursor = startDate
            while (!cursor.isAfter(today)) {
                dates.add(cursor)
                cursor = cursor.plusDays(1)
            }

            val windowStart = startDate.atStartOfDay(IST_ZONE).toInstant()
            val windowEnd = today.plusDays(1).atStartOfDay(IST_ZONE).toInstant()

            // 1. Steps: deduplicated daily aggregate per IST calendar day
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
                    val total = agg[StepsRecord.COUNT_TOTAL]
                    if (total != null && total > 0L) {
                        stepsByDate[date] = total.toInt()
                    }
                }
            }

            // 2. Weight: keep latest valid measurement per IST day (40..220 kg)
            val weightByDate = mutableMapOf<LocalDate, TimestampedValue>()
            if (WEIGHT_PERMISSION in granted) {
                val records = readAllRecords(client, WeightRecord::class, windowStart, windowEnd)
                for (rec in records) {
                    val kg = rec.weight.inKilograms
                    if (kg < 40.0 || kg > 220.0) continue
                    val dt = rec.time.atZone(IST_ZONE).toLocalDate()
                    if (dt.isBefore(startDate) || dt.isAfter(today)) continue
                    val prev = weightByDate[dt]
                    if (prev == null || rec.time.isAfter(prev.time)) {
                        weightByDate[dt] = TimestampedValue(rec.time, round2(kg))
                    }
                }
            }

            // 3. Body Fat %: keep latest valid measurement per IST day (4..55%)
            val bodyFatByDate = mutableMapOf<LocalDate, TimestampedValue>()
            if (BODY_FAT_PERMISSION in granted) {
                val records = readAllRecords(client, BodyFatRecord::class, windowStart, windowEnd)
                for (rec in records) {
                    val pct = rec.percentage.value
                    if (pct < 4.0 || pct > 55.0) continue
                    val dt = rec.time.atZone(IST_ZONE).toLocalDate()
                    if (dt.isBefore(startDate) || dt.isAfter(today)) continue
                    val prev = bodyFatByDate[dt]
                    if (prev == null || rec.time.isAfter(prev.time)) {
                        bodyFatByDate[dt] = TimestampedValue(rec.time, round2(pct))
                    }
                }
            }

            // 4. Sleep: interval union minus AWAKE/OUT_OF_BED stages, isolating 10:00-18:00 <120m naps
            val nocturnalIntervalsByDate = mutableMapOf<LocalDate, MutableList<IntervalMs>>()
            val napMinutesByDate = mutableMapOf<LocalDate, Int>()
            if (SLEEP_PERMISSION in granted) {
                val sleepWindowStart = startDate.minusDays(1).atStartOfDay(IST_ZONE).toInstant()
                val records = readAllRecords(client, SleepSessionRecord::class, sleepWindowStart, windowEnd)
                for (rec in records) {
                    val grossMin = Duration.between(rec.startTime, rec.endTime).toMinutes()
                    if (grossMin <= 0L) continue
                    val wakeDate = rec.endTime.atZone(IST_ZONE).toLocalDate()
                    if (wakeDate.isBefore(startDate) || wakeDate.isAfter(today)) continue

                    val cleanIntervals = subtractAwakeStages(
                        sessionStart = rec.startTime.toEpochMilli(),
                        sessionEnd = rec.endTime.toEpochMilli(),
                        stages = rec.stages,
                    )
                    if (cleanIntervals.isEmpty()) continue

                    val netMin = (sumMergedDurationMs(cleanIntervals) / 60_000L).toInt()
                    if (netMin <= 0) continue

                    if (isDaytimeNap(rec.startTime, rec.endTime, netMin)) {
                        napMinutesByDate[wakeDate] = (napMinutesByDate[wakeDate] ?: 0) + netMin
                    } else {
                        nocturnalIntervalsByDate.getOrPut(wakeDate) { mutableListOf() }.addAll(cleanIntervals)
                    }
                }
            }

            // 5. ExerciseSessions: native duration filters + origin metadata + cardio time windows for HR
            val sportsByDate = mutableMapOf<LocalDate, MutableList<JSONObject>>()
            val swimMinByDate = mutableMapOf<LocalDate, Int>()
            val cardioWindowsByDate = mutableMapOf<LocalDate, MutableList<IntervalMs>>()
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
                    val dataOrigin = rec.metadata.dataOrigin.packageName
                    val originLower = dataOrigin.lowercase()
                    val isSamsungOrigin =
                        originLower.contains("shealth") || originLower.contains("samsung")

                    val sportObj = JSONObject().apply {
                        put("id", "hc_$rawId")
                        put("kind", mapped.kind)
                        put("label", mapped.label)
                        put("durationMin", durationMin)
                        put("startIso", startIso)
                        put("dataOrigin", dataOrigin)
                        put("isSamsungOrigin", isSamsungOrigin)
                    }

                    sportsByDate.getOrPut(dt) { mutableListOf() }.add(sportObj)
                    cardioWindowsByDate.getOrPut(dt) { mutableListOf() }
                        .add(IntervalMs(rec.startTime.toEpochMilli(), rec.endTime.toEpochMilli()))
                    if (mapped.sportType == "swimming") {
                        swimMinByDate[dt] = (swimMinByDate[dt] ?: 0) + durationMin
                    }
                }
            }

            // 6. Resting Heart Rate: keep latest valid measurement per IST day
            val restingHrByDate = mutableMapOf<LocalDate, TimestampedValue>()
            if (RESTING_HR_PERMISSION in granted) {
                val records = readAllRecords(client, RestingHeartRateRecord::class, windowStart, windowEnd)
                for (rec in records) {
                    val bpm = rec.beatsPerMinute.toDouble()
                    if (bpm < 30.0 || bpm > 220.0) continue
                    val dt = rec.time.atZone(IST_ZONE).toLocalDate()
                    if (dt.isBefore(startDate) || dt.isAfter(today)) continue
                    val prev = restingHrByDate[dt]
                    if (prev == null || rec.time.isAfter(prev.time)) {
                        restingHrByDate[dt] = TimestampedValue(rec.time, bpm)
                    }
                }
            }

            // 7. Cardio Exercise Heart Rate: average samples inside qualifying sport windows per IST day
            val cardioHrSumByDate = mutableMapOf<LocalDate, Long>()
            val cardioHrCountByDate = mutableMapOf<LocalDate, Int>()
            if (HEART_RATE_PERMISSION in granted && cardioWindowsByDate.isNotEmpty()) {
                val hrRecords = readAllRecords(client, HeartRateRecord::class, windowStart, windowEnd)
                for (rec in hrRecords) {
                    for (sample in rec.samples) {
                        val bpm = sample.beatsPerMinute
                        if (bpm < 30L || bpm > 240L) continue
                        val dt = sample.time.atZone(IST_ZONE).toLocalDate()
                        val windows = cardioWindowsByDate[dt] ?: continue
                        val tMs = sample.time.toEpochMilli()
                        val inCardio = windows.any { tMs >= it.start && tMs <= it.end }
                        if (!inCardio) continue
                        cardioHrSumByDate[dt] = (cardioHrSumByDate[dt] ?: 0L) + bpm
                        cardioHrCountByDate[dt] = (cardioHrCountByDate[dt] ?: 0) + 1
                    }
                }
            }

            val daysArray = JSONArray()
            for (date in dates) {
                val dateKey = date.toString()
                val stepsVal = stepsByDate[date]
                val weightVal = weightByDate[date]?.value
                val bodyFatVal = bodyFatByDate[date]?.value

                val rawIntervals = nocturnalIntervalsByDate[date]
                val sleepUnionVal = if (!rawIntervals.isNullOrEmpty()) {
                    val unionHours = round2(sumMergedDurationMs(rawIntervals) / 3_600_000.0)
                    if (unionHours in 0.25..18.0) unionHours else null
                } else {
                    null
                }
                val napMinVal = (napMinutesByDate[date] ?: 0).coerceAtMost(240)
                val restingHrVal = restingHrByDate[date]?.value?.roundToInt()
                val hrCount = cardioHrCountByDate[date] ?: 0
                val avgCardioHrVal = if (hrCount > 0) {
                    ((cardioHrSumByDate[date] ?: 0L).toDouble() / hrCount).roundToInt()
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
                        put("sleepHours", sleepUnionVal ?: JSONObject.NULL)
                        put("sleepUnionHours", sleepUnionVal ?: JSONObject.NULL)
                        put("napMinutes", napMinVal)
                        put("restingHrBpm", restingHrVal ?: JSONObject.NULL)
                        put("avgCardioHrBpm", avgCardioHrVal ?: JSONObject.NULL)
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

    private fun isDaytimeNap(startTime: Instant, endTime: Instant, netMin: Int): Boolean {
        if (netMin <= 0 || netMin >= 120) return false
        val startIst = startTime.atZone(IST_ZONE)
        val endIst = endTime.atZone(IST_ZONE)
        if (startIst.toLocalDate() != endIst.toLocalDate()) return false
        val startMinutesOfDay = startIst.hour * 60 + startIst.minute
        val endMinutesOfDay = endIst.hour * 60 + endIst.minute
        return startMinutesOfDay >= 10 * 60 && endMinutesOfDay <= 18 * 60
    }

    private fun subtractAwakeStages(
        sessionStart: Long,
        sessionEnd: Long,
        stages: List<SleepSessionRecord.Stage>,
    ): List<IntervalMs> {
        if (sessionEnd <= sessionStart) return emptyList()
        var current = listOf(IntervalMs(sessionStart, sessionEnd))
        for (stage in stages) {
            if (stage.stage != SleepSessionRecord.STAGE_TYPE_AWAKE &&
                stage.stage != SleepSessionRecord.STAGE_TYPE_OUT_OF_BED
            ) {
                continue
            }
            val cutStart = stage.startTime.toEpochMilli()
            val cutEnd = stage.endTime.toEpochMilli()
            if (cutEnd <= cutStart) continue
            val next = mutableListOf<IntervalMs>()
            for (seg in current) {
                if (cutEnd <= seg.start || cutStart >= seg.end) {
                    next.add(seg)
                } else {
                    if (cutStart > seg.start) {
                        next.add(IntervalMs(seg.start, cutStart))
                    }
                    if (cutEnd < seg.end) {
                        next.add(IntervalMs(cutEnd, seg.end))
                    }
                }
            }
            current = next
            if (current.isEmpty()) break
        }
        return current
    }

    private fun sumMergedDurationMs(intervals: List<IntervalMs>): Long {
        if (intervals.isEmpty()) return 0L
        val sorted = intervals.sortedBy { it.start }
        var total = 0L
        var curStart = sorted[0].start
        var curEnd = sorted[0].end
        for (i in 1 until sorted.size) {
            val item = sorted[i]
            if (item.start <= curEnd) {
                if (item.end > curEnd) curEnd = item.end
            } else {
                total += (curEnd - curStart).coerceAtLeast(0L)
                curStart = item.start
                curEnd = item.end
            }
        }
        total += (curEnd - curStart).coerceAtLeast(0L)
        return total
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

        if (sportType == "swimming" && durationMin < 15) {
            return null
        }
        if (sportType == "walking" && durationMin < 25) {
            return null
        }
        if (sportType != "walking" && sportType != "swimming" && durationMin < 20) {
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
