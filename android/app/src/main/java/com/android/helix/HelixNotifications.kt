package com.android.helix

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

class HelixNotifications(private val context: Context) {
    companion object {
        const val CHANNEL_ID = "helix_sessions"
        const val EXTRA_NOTIFICATION_ID = "helix_notification_id"
        const val EXTRA_NOTIFICATION_TAG = "helix_notification_tag"
    }

    fun permissionState(): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return "default"
        }
        return if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            "granted"
        } else {
            "denied"
        }
    }

    fun show(id: String, title: String, body: String, tag: String, silent: Boolean) {
        if (permissionState() != "granted") return
        try {
            ensureChannel()
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(EXTRA_NOTIFICATION_ID, id)
                putExtra(EXTRA_NOTIFICATION_TAG, tag)
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val builder = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_helix)
                .setContentTitle(title.ifBlank { context.getString(R.string.app_name) })
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
            if (silent) {
                builder.setSilent(true)
            }
            NotificationManagerCompat.from(context).notify(id.hashCode(), builder.build())
        } catch (_: SecurityException) {
            // Permission was revoked between the check and notify().
        }
    }

    fun cancel(id: String) {
        NotificationManagerCompat.from(context).cancel(id.hashCode())
    }

    private fun ensureChannel() {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.notification_channel_sessions),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = context.getString(R.string.notification_channel_sessions_description)
            enableVibration(true)
        }
        manager.createNotificationChannel(channel)
    }
}
