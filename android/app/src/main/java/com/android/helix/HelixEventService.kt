package com.android.helix

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Foreground service that keeps /api/events connected while the WebView is not
 * connected in the foreground and posts native notifications for permission
 * requests and finished/failed runs. Permission notifications include Allow /
 * Deny actions that answer the RPC directly, and all notifications open the
 * exact session when tapped.
 */
class HelixEventService : Service() {
    companion object {
        private const val TAG = "HelixEventService"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
        private const val WS_RECONNECT_MIN_MS = 2_000L
        private const val WS_RECONNECT_MAX_MS = 30_000L
        const val ACTION_RESPOND_PERMISSION = "com.android.helix.action.RESPOND_PERMISSION"
        const val ACTION_RELOAD = "com.android.helix.action.RELOAD"
        const val ACTION_START = "com.android.helix.action.START"
        const val EXTRA_REQUEST_ID = "helix_request_id"
        const val EXTRA_OPTION_ID = "helix_option_id"
        const val EXTRA_NOTIFICATION_KEY = "helix_notification_key"
        const val EXTRA_NOTIFICATION_TAG = "helix_notification_tag"

        @Volatile
        var appForeground: Boolean = false

        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(
                    context,
                    Intent(context, HelixEventService::class.java).setAction(ACTION_RELOAD),
                )
            } catch (t: Throwable) {
                Log.w(TAG, "Unable to start HelixEventService", t)
            }
        }

        fun startIfConfigured(context: Context) {
            if (HelixBackgroundConfig.load(context) == null) return
            try {
                ContextCompat.startForegroundService(
                    context,
                    Intent(context, HelixEventService::class.java).setAction(ACTION_START),
                )
            } catch (t: Throwable) {
                Log.w(TAG, "Unable to start HelixEventService", t)
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, HelixEventService::class.java))
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val httpExecutor = Executors.newSingleThreadExecutor()
    private val titleExecutor = Executors.newSingleThreadExecutor()
    private val sessionTitles = ConcurrentHashMap<String, String>()
    private val teamworkWorking = ConcurrentHashMap<String, Boolean>()
    private val promptStartedAt = ConcurrentHashMap<String, Long>()
    private val teamworkStartedAt = ConcurrentHashMap<String, Long>()

    private var wsClient: OkHttpClient? = null
    private val rpcClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .writeTimeout(8, TimeUnit.SECONDS)
            .build()
    }
    private val titleClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(2, TimeUnit.SECONDS)
            .readTimeout(2, TimeUnit.SECONDS)
            .build()
    }

    @Volatile
    private var config: HelixBackgroundConfig? = null

    @Volatile
    private var currentUrl: String? = null

    private var currentSocket: WebSocket? = null
    private var reconnectRunnable: Runnable? = null
    private var reconnectAttempt = 0
    private var destroyed = false

    override fun onCreate() {
        super.onCreate()
        destroyed = false
        createServiceChannel()
        startForeground(
            HelixNotifications.SERVICE_NOTIFICATION_ID,
            buildForegroundNotification(getString(R.string.notification_background_connecting)),
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (HelixBackgroundConfig.load(this) == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        when (intent?.action) {
            ACTION_RESPOND_PERMISSION -> {
                handlePermissionAction(intent)
                ensureConnectedIfIdle()
            }
            ACTION_RELOAD -> reloadConnection()
            ACTION_START, null -> {
                if (currentSocket == null && reconnectRunnable == null) {
                    connectNow(true)
                }
            }
            else -> reloadConnection()
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        destroyed = true
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
        currentSocket?.close(1000, "service destroyed")
        currentSocket = null
        httpExecutor.shutdownNow()
        titleExecutor.shutdownNow()
        wsClient?.dispatcher?.executorService?.shutdown()
        wsClient?.connectionPool?.evictAll()
        super.onDestroy()
    }

    private fun ensureConnectedIfIdle() {
        if (currentSocket == null && reconnectRunnable == null) {
            mainHandler.post { connectNow(false) }
        }
    }

    private fun reloadConnection() {
        if (HelixBackgroundConfig.load(this) == null) {
            stopSelf()
            return
        }
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
        currentSocket?.close(1000, "reload")
        currentSocket = null
        currentUrl = null
        reconnectAttempt = 0
        sessionTitles.clear()
        teamworkWorking.clear()
        promptStartedAt.clear()
        teamworkStartedAt.clear()
        connectNow(true)
    }

    private fun connectNow(resetBackoff: Boolean) {
        if (destroyed) return
        val cfg = HelixBackgroundConfig.load(this)
        if (cfg == null) {
            stopSelf()
            return
        }
        config = cfg
        val urls = cfg.urls()
        if (urls.isEmpty()) {
            scheduleReconnect()
            return
        }
        if (resetBackoff) reconnectAttempt = 0
        val preferred = currentUrl
        val ordered = if (preferred != null && urls.contains(preferred)) {
            listOf(preferred) + urls.filter { it != preferred }
        } else {
            urls
        }
        connectCandidate(ordered, 0)
    }

    private fun connectCandidate(candidates: List<String>, index: Int) {
        if (destroyed) return
        if (index >= candidates.size) {
            scheduleReconnect()
            return
        }
        val cfg = config ?: HelixBackgroundConfig.load(this) ?: return
        val baseUrl = candidates[index]
        val wsUrl = buildWebSocketUrl(baseUrl, cfg)
        if (wsUrl == null) {
            connectCandidate(candidates, index + 1)
            return
        }
        val client = wsClient ?: OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(25, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
            .also { wsClient = it }
        val request = Request.Builder().url(wsUrl).build()
        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                mainHandler.post {
                    if (destroyed || currentSocket !== webSocket) {
                        webSocket.close(1000, "stale")
                        return@post
                    }
                    currentUrl = baseUrl
                    reconnectAttempt = 0
                    updateForegroundNotification(
                        getString(R.string.notification_background_connected),
                    )
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (!destroyed) handleEventText(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                mainHandler.post {
                    if (currentSocket === webSocket) {
                        currentSocket = null
                        connectCandidate(candidates, index + 1)
                    }
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                mainHandler.post {
                    if (currentSocket === webSocket) {
                        currentSocket = null
                        Log.w(TAG, "WebSocket failure for $baseUrl", t)
                        connectCandidate(candidates, index + 1)
                    }
                }
            }
        }
        currentSocket = client.newWebSocket(request, listener)
    }

    private fun scheduleReconnect() {
        if (destroyed) return
        updateForegroundNotification(getString(R.string.notification_background_reconnecting))
        val exponent = minOf(reconnectAttempt, 4)
        val delay = minOf(WS_RECONNECT_MAX_MS, WS_RECONNECT_MIN_MS * (1L shl exponent))
        reconnectAttempt += 1
        val runnable = Runnable {
            reconnectRunnable = null
            connectNow(false)
        }
        reconnectRunnable = runnable
        mainHandler.postDelayed(runnable, delay)
    }

    private fun buildWebSocketUrl(baseUrl: String, cfg: HelixBackgroundConfig): String? {
        val parsed = baseUrl.toHttpUrlOrNull() ?: return null
        val httpUrl = parsed.newBuilder()
            .addPathSegment("api")
            .addPathSegment("events")
            .addQueryParameter("token", cfg.token)
            .addQueryParameter("deviceId", cfg.deviceId)
            .build()
            .toString()
        return when {
            httpUrl.startsWith("https://") -> "wss://" + httpUrl.removePrefix("https://")
            httpUrl.startsWith("http://") -> "ws://" + httpUrl.removePrefix("http://")
            else -> null
        }
    }

    private fun orderedCandidateUrls(cfg: HelixBackgroundConfig): List<String> {
        val urls = cfg.urls()
        val preferred = currentUrl
        return if (preferred != null && urls.contains(preferred)) {
            listOf(preferred) + urls.filter { it != preferred }
        } else {
            urls
        }
    }

    private fun handleEventText(text: String) {
        val message = try {
            JSONObject(text)
        } catch (_: Exception) {
            return
        }
        val event = message.optString("event").trim()
        val payload = message.optJSONObject("payload") ?: return
        when (event) {
            "session-updated" -> {
                val summary = HelixEventParser.parseSessionUpdated(payload) ?: return
                sessionTitles[summary.id] = summary.title
            }
            "acp-permission-request" -> {
                val request = HelixEventParser.parsePermissionRequest(payload) ?: return
                handlePermissionRequest(request)
            }
            "prompt-update" -> {
                val update = HelixEventParser.parsePromptUpdate(payload) ?: return
                val now = SystemClock.elapsedRealtime()
                if (startsPromptRun(update.type)) {
                    promptStartedAt.putIfAbsent(update.sessionId, now)
                }
                if (update.type == "stop" || update.type == "error") {
                    val startedAt = promptStartedAt.remove(update.sessionId)
                    val measuredDuration = startedAt?.let { (now - it).coerceAtLeast(0L) }
                    postCompletionNotification(
                        sessionId = update.sessionId,
                        failed = update.type == "error",
                        message = if (update.type == "error") update.message else null,
                        durationMs = update.durationMs ?: measuredDuration,
                    )
                }
            }
            "teamwork:run_updated" -> {
                val update = HelixEventParser.parseTeamworkRun(payload) ?: return
                val now = SystemClock.elapsedRealtime()
                val working = HelixEventParser.isTeamworkWorking(update.status)
                val wasWorking = teamworkWorking.put(update.sessionId, working) == true
                if (working) {
                    if (!wasWorking) {
                        teamworkStartedAt[update.sessionId] = now
                    }
                } else if (wasWorking) {
                    val startedAt = teamworkStartedAt.remove(update.sessionId)
                    val measuredDuration = startedAt?.let { (now - it).coerceAtLeast(0L) }
                    val durationMs = update.durationMs ?: measuredDuration
                    when (update.status) {
                        "completed" -> postCompletionNotification(
                            sessionId = update.sessionId,
                            failed = false,
                            message = null,
                            durationMs = durationMs,
                        )
                        "failed", "cancelled" -> postCompletionNotification(
                            sessionId = update.sessionId,
                            failed = true,
                            message = null,
                            durationMs = durationMs,
                        )
                    }
                } else {
                    teamworkStartedAt.remove(update.sessionId)
                }
            }
        }
    }

    private fun handlePermissionRequest(request: HelixPermissionRequest) {
        if (appForeground) return
        val actions = HelixEventParser.pickPermissionActions(request.options)
        val cfg = config ?: HelixBackgroundConfig.load(this)
        val backendId = cfg?.backendId.orEmpty()
        val targetSessionId =
            request.parentSessionId?.takeIf { it.isNotBlank() } ?: request.sessionId
        val parts = mutableListOf<String>()
        sessionTitles[targetSessionId]?.takeIf { it.isNotBlank() }?.let { parts.add(it) }
        sessionTitles[request.sessionId]?.takeIf { it.isNotBlank() }?.let {
            if (!parts.contains(it)) parts.add(it)
        }
        request.title.takeIf { it.isNotBlank() }?.let { parts.add(it) }
        request.toolName?.let { tool ->
            if (parts.none { it.contains(tool, ignoreCase = true) }) parts.add(tool)
        }
        val body = parts.joinToString(" · ")
            .ifBlank { getString(R.string.notification_session_fallback) }
            .take(300)
        HelixNotifications(this).showEventNotification(
            key = "permission-${request.requestId}",
            tag = HelixNotifications.TAG_PERMISSION,
            title = getString(R.string.notification_permission_required),
            body = body,
            sessionId = targetSessionId,
            backendId = backendId,
            requestId = request.requestId,
            allowOptionId = actions.allowOptionId,
            rejectOptionId = actions.rejectOptionId,
            timeoutMs = 15 * 60 * 1000L,
        )
    }

    private fun startsPromptRun(type: String): Boolean = when (type) {
        "delta", "thoughtDelta", "toolCall", "plan", "subagentUpdate" -> true
        else -> false
    }

    private fun postCompletionNotification(
        sessionId: String,
        failed: Boolean,
        message: String?,
        durationMs: Long?,
    ) {
        if (appForeground || sessionId.isBlank()) return
        val cfg = config ?: HelixBackgroundConfig.load(this)
        val backendId = cfg?.backendId.orEmpty()
        val cachedTitle = sessionTitles[sessionId]?.takeIf { it.isNotBlank() }
        if (cachedTitle != null || cfg == null) {
            showCompletionNotification(
                sessionId = sessionId,
                backendId = backendId,
                chatName = cachedTitle ?: getString(R.string.notification_session_fallback),
                failed = failed,
                message = message,
                durationMs = durationMs,
            )
            return
        }
        titleExecutor.execute {
            if (appForeground) return@execute
            val fetched = fetchSessionTitle(cfg, sessionId)?.takeIf { it.isNotBlank() }
            if (fetched != null) sessionTitles[sessionId] = fetched
            showCompletionNotification(
                sessionId = sessionId,
                backendId = backendId,
                chatName = fetched
                    ?: sessionTitles[sessionId]?.takeIf { it.isNotBlank() }
                    ?: getString(R.string.notification_session_fallback),
                failed = failed,
                message = message,
                durationMs = durationMs,
            )
        }
    }

    private fun showCompletionNotification(
        sessionId: String,
        backendId: String,
        chatName: String,
        failed: Boolean,
        message: String?,
        durationMs: Long?,
    ) {
        val body = HelixEventParser.formatCompletionBody(
            chatName = chatName,
            durationMs = durationMs,
            failed = failed,
            errorMessage = message,
        )
        HelixNotifications(this).showEventNotification(
            key = "session-$sessionId",
            tag = HelixNotifications.TAG_SESSION,
            title = getString(
                if (failed) R.string.notification_run_failed else R.string.notification_run_finished,
            ),
            body = body,
            sessionId = sessionId,
            backendId = backendId,
        )
    }

    private fun fetchSessionTitle(
        cfg: HelixBackgroundConfig,
        sessionId: String,
    ): String? {
        val body = JSONObject().put("id", sessionId).toString()
        for (baseUrl in orderedCandidateUrls(cfg)) {
            try {
                val request = Request.Builder()
                    .url("$baseUrl/api/rpc/get_session")
                    .header("Authorization", "Bearer ${cfg.token}")
                    .header("X-Helix-Device-Id", cfg.deviceId)
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                titleClient.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) return@use
                    val json = JSONObject(response.body?.string() ?: return@use)
                    val title = json.optString("title").trim()
                    if (title.isNotEmpty()) return title
                }
            } catch (_: Exception) {
                // Try the next address.
            }
        }
        return null
    }

    private fun handlePermissionAction(intent: Intent) {
        val requestId = intent.getStringExtra(EXTRA_REQUEST_ID)?.trim().orEmpty()
        if (requestId.isEmpty()) return
        val optionId = intent.getStringExtra(EXTRA_OPTION_ID)?.trim()?.takeIf { it.isNotEmpty() }
        val notificationKey = intent.getStringExtra(EXTRA_NOTIFICATION_KEY)
        val notificationTag = intent.getStringExtra(EXTRA_NOTIFICATION_TAG)
        httpExecutor.execute {
            val ok = respondPermission(requestId, optionId)
            if (ok) {
                if (!notificationKey.isNullOrBlank() && !notificationTag.isNullOrBlank()) {
                    HelixNotifications(this).cancelEventNotification(
                        notificationKey,
                        notificationTag,
                    )
                }
            } else {
                mainHandler.post {
                    Toast.makeText(
                        applicationContext,
                        R.string.notification_action_failed,
                        Toast.LENGTH_SHORT,
                    ).show()
                }
            }
        }
    }

    private fun respondPermission(requestId: String, optionId: String?): Boolean {
        val cfg = HelixBackgroundConfig.load(this) ?: return false
        val args = JSONObject()
            .put("requestId", requestId)
            .put("optionId", optionId ?: JSONObject.NULL)
            .put("scope", JSONObject.NULL)
        val body = args.toString()
        for (baseUrl in orderedCandidateUrls(cfg)) {
            try {
                val request = Request.Builder()
                    .url("$baseUrl/api/rpc/respond_permission")
                    .header("Authorization", "Bearer ${cfg.token}")
                    .header("X-Helix-Device-Id", cfg.deviceId)
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                rpcClient.newCall(request).execute().use { response ->
                    if (response.isSuccessful) return true
                    if (response.code == 401) return false
                }
            } catch (_: Exception) {
                // Try the fallback URL.
            }
        }
        return false
    }

    private fun createServiceChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(HelixNotifications.SERVICE_CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            HelixNotifications.SERVICE_CHANNEL_ID,
            getString(R.string.notification_channel_background),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = getString(R.string.notification_channel_background_description)
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildForegroundNotification(statusText: String): Notification {
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            HelixNotifications.SERVICE_NOTIFICATION_ID,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, HelixNotifications.SERVICE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_helix)
            .setContentTitle(getString(R.string.notification_background_title))
            .setContentText(statusText)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun updateForegroundNotification(statusText: String) {
        try {
            NotificationManagerCompat.from(this).notify(
                HelixNotifications.SERVICE_NOTIFICATION_ID,
                buildForegroundNotification(statusText),
            )
        } catch (_: SecurityException) {
            // Ignore if notifications were revoked.
        }
    }
}
