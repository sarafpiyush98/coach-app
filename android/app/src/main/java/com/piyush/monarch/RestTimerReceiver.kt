package com.piyush.monarch

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class RestTimerReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        // Suppress notification when the user is actively viewing the app;
        // JS plays the Web Audio chime + synchronized LRA haptic in-app.
        if (MainActivity.isAppInForeground.get()) {
            return
        }

        val title = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
            ?: "READY TO STRIKE"
        val body = intent?.getStringExtra(EXTRA_BODY)?.takeIf { it.isNotBlank() }
            ?: "Rest timer finished. Next set awaits."

        ensureChannel(context)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val prefs = context.applicationContext.getSharedPreferences(
            MainActivity.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val audioMuted = prefs.getBoolean(MainActivity.KEY_AUDIO_MUTED, false)
        val hapticMode = prefs.getString(MainActivity.KEY_HAPTIC_MODE, "full") ?: "full"
        val vibeOff = hapticMode == "off"

        val selectedChannelId = when {
            !audioMuted && !vibeOff -> CHANNEL_DEFAULT_V2
            !audioMuted && vibeOff -> CHANNEL_TONE_V2
            audioMuted && !vibeOff -> CHANNEL_VIBE_V2
            else -> CHANNEL_SILENT_V2
        }

        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            context,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, selectedChannelId)
            .setSmallIcon(R.drawable.ic_monarch_notif)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(contentPendingIntent)

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            if (!audioMuted) {
                builder.setSound(chimeUri(context))
            } else {
                builder.setSound(null)
            }
            if (!vibeOff) {
                builder.setVibrate(VIBE_PATTERN)
            } else {
                builder.setVibrate(longArrayOf(0L))
            }
        }

        val manager = context.getSystemService(NotificationManager::class.java)
        try {
            manager?.notify(NOTIFICATION_ID, builder.build())
        } catch (_: SecurityException) {
            // Notification permission revoked by user
        }
    }

    companion object {
        const val CHANNEL_DEFAULT_V2 = "monarch_rest_timer_v2"
        const val CHANNEL_TONE_V2 = "monarch_rest_timer_tone_v2"
        const val CHANNEL_VIBE_V2 = "monarch_rest_timer_vibe_v2"
        const val CHANNEL_SILENT_V2 = "monarch_rest_timer_silent_v2"
        const val CHANNEL_ID = CHANNEL_DEFAULT_V2
        const val NOTIFICATION_ID = 1001
        private const val LEGACY_CHANNEL_ID = "monarch_rest_timer"
        private const val REQUEST_CODE = 4001
        private const val EXTRA_TITLE = "extra_title"
        private const val EXTRA_BODY = "extra_body"
        private val VIBE_PATTERN = longArrayOf(0L, 45L, 55L, 95L)

        private fun chimeUri(context: Context): Uri =
            Uri.parse(
                "${ContentResolver.SCHEME_ANDROID_RESOURCE}://${context.packageName}/${R.raw.monarch_rest_chime}"
            )

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            try {
                if (manager.getNotificationChannel(LEGACY_CHANNEL_ID) != null) {
                    manager.deleteNotificationChannel(LEGACY_CHANNEL_ID)
                }
            } catch (_: Exception) {
                // Non-fatal cleanup
            }

            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val sound = chimeUri(context)
            val desc = context.getString(R.string.rest_channel_desc)

            ensureSingleChannel(
                manager = manager,
                id = CHANNEL_DEFAULT_V2,
                name = context.getString(R.string.rest_channel_name),
                desc = desc,
                sound = sound,
                audioAttrs = audioAttrs,
                vibrate = true
            )
            ensureSingleChannel(
                manager = manager,
                id = CHANNEL_TONE_V2,
                name = context.getString(R.string.rest_channel_tone_name),
                desc = desc,
                sound = sound,
                audioAttrs = audioAttrs,
                vibrate = false
            )
            ensureSingleChannel(
                manager = manager,
                id = CHANNEL_VIBE_V2,
                name = context.getString(R.string.rest_channel_vibe_name),
                desc = desc,
                sound = null,
                audioAttrs = null,
                vibrate = true
            )
            ensureSingleChannel(
                manager = manager,
                id = CHANNEL_SILENT_V2,
                name = context.getString(R.string.rest_channel_silent_name),
                desc = desc,
                sound = null,
                audioAttrs = null,
                vibrate = false
            )
        }

        private fun ensureSingleChannel(
            manager: NotificationManager,
            id: String,
            name: String,
            desc: String,
            sound: Uri?,
            audioAttrs: AudioAttributes?,
            vibrate: Boolean,
        ) {
            if (manager.getNotificationChannel(id) != null) return
            val channel = NotificationChannel(
                id,
                name,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = desc
                if (vibrate) {
                    enableVibration(true)
                    vibrationPattern = VIBE_PATTERN
                } else {
                    enableVibration(false)
                }
                if (sound != null && audioAttrs != null) {
                    setSound(sound, audioAttrs)
                } else {
                    setSound(null, null)
                }
            }
            manager.createNotificationChannel(channel)
        }

        fun schedule(context: Context, delaySec: Int, title: String, body: String) {
            val appContext = context.applicationContext
            ensureChannel(appContext)
            cancel(appContext)

            val alarmManager = appContext.getSystemService(AlarmManager::class.java) ?: return
            val intent = Intent(appContext, RestTimerReceiver::class.java).apply {
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_BODY, body)
            }
            val pendingIntent = PendingIntent.getBroadcast(
                appContext,
                REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val triggerAtMs = SystemClock.elapsedRealtime() + delaySec.coerceAtLeast(1) * 1000L
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setExactAndAllowWhileIdle(
                        AlarmManager.ELAPSED_REALTIME_WAKEUP,
                        triggerAtMs,
                        pendingIntent
                    )
                } else {
                    alarmManager.setAndAllowWhileIdle(
                        AlarmManager.ELAPSED_REALTIME_WAKEUP,
                        triggerAtMs,
                        pendingIntent
                    )
                }
            } else {
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    triggerAtMs,
                    pendingIntent
                )
            }
        }

        fun cancel(context: Context) {
            val appContext = context.applicationContext
            val alarmManager = appContext.getSystemService(AlarmManager::class.java)
            val intent = Intent(appContext, RestTimerReceiver::class.java)
            val pendingIntent = PendingIntent.getBroadcast(
                appContext,
                REQUEST_CODE,
                intent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (pendingIntent != null && alarmManager != null) {
                alarmManager.cancel(pendingIntent)
                pendingIntent.cancel()
            }
            val manager = appContext.getSystemService(NotificationManager::class.java)
            manager?.cancel(NOTIFICATION_ID)
        }
    }
}
