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
        const val SERVICE_CHANNEL_ID = "helix_background"
        const val SERVICE_NOTIFICATION_ID = 1001
        const val EXTRA_NOTIFICATION_ID = "helix_notification_id"
        const val EXTRA_NOTIFICATION_TAG = "helix_notification_tag"
        const val EXTRA_SESSION_ID = "helix_session_id"
        const val EXTRA_BACKEND_ID = "helix_backend_id"
        const val TAG_PERMISSION = "helix_permission"
        const val TAG_SESSION = "helix_session"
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

    fun showEventNotification(
        key: String,
        tag: String,
        title: String,
        body: String,
        sessionId: String,
        backendId: String,
        requestId: String? = null,
        allowOptionId: String? = null,
        rejectOptionId: String? = null,
        timeoutMs: Long? = null,
    ) {
        if (permissionState() != "granted") return
        try {
            ensureChannel()
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(EXTRA_SESSION_ID, sessionId)
                if (backendId.isNotEmpty()) {
                    putExtra(EXTRA_BACKEND_ID, backendId)
                }
            }
            val openPendingIntent = PendingIntent.getActivity(
                context,
                key.hashCode(),
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val builder = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_helix)
                .setContentTitle(title.ifBlank { context.getString(R.string.app_name) })
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(openPendingIntent)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setOnlyAlertOnce(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)

            if (requestId != null) {
                if (!allowOptionId.isNullOrBlank()) {
                    builder.addAction(
                        0,
                        context.getString(R.string.notification_action_allow),
                        permissionActionPendingIntent(
                            key = "$key:allow",
                            requestId = requestId,
                            optionId = allowOptionId,
                            notificationKey = key,
                            notificationTag = tag,
                        ),
                    )
                }
                builder.addAction(
                    0,
                    context.getString(R.string.notification_action_deny),
                    permissionActionPendingIntent(
                        key = "$key:deny",
                        requestId = requestId,
                        optionId = rejectOptionId ?: "",
                        notificationKey = key,
                        notificationTag = tag,
                    ),
                )
                if (timeoutMs != null) {
                    builder.setTimeoutAfter(timeoutMs)
                }
            }
            builder.addAction(
                0,
                context.getString(R.string.notification_action_open),
                openPendingIntent,
            )

            NotificationManagerCompat.from(context).notify(
                tag,
                key.hashCode(),
                builder.build(),
            )
        } catch (_: SecurityException) {
            // Permission was revoked between the check and notify().
        }
    }

    fun cancelEventNotification(key: String, tag: String) {
        NotificationManagerCompat.from(context).cancel(tag, key.hashCode())
    }

    fun cancelSessionNotifications() {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val active = try {
            manager.activeNotifications
        } catch (_: SecurityException) {
            return
        }
        for (notification in active) {
            if (notification.notification.channelId == CHANNEL_ID) {
                manager.cancel(notification.tag, notification.id)
            }
        }
    }

    private fun permissionActionPendingIntent(
        key: String,
        requestId: String,
        optionId: String,
        notificationKey: String,
        notificationTag: String,
    ): PendingIntent {
        val intent = Intent(context, HelixEventService::class.java).apply {
            action = HelixEventService.ACTION_RESPOND_PERMISSION
            putExtra(HelixEventService.EXTRA_REQUEST_ID, requestId)
            putExtra(HelixEventService.EXTRA_OPTION_ID, optionId)
            putExtra(HelixEventService.EXTRA_NOTIFICATION_KEY, notificationKey)
            putExtra(HelixEventService.EXTRA_NOTIFICATION_TAG, notificationTag)
        }
        return PendingIntent.getForegroundService(
            context,
            key.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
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
