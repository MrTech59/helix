package com.android.helix

import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.util.Locale

data class HelixPermissionOption(
    val optionId: String,
    val name: String,
    val kind: String,
)

data class HelixPermissionRequest(
    val requestId: String,
    val sessionId: String,
    val parentSessionId: String?,
    val title: String,
    val toolName: String?,
    val options: List<HelixPermissionOption>,
)

data class HelixPermissionActions(
    val allowOptionId: String?,
    val rejectOptionId: String?,
)

data class HelixPromptUpdate(
    val sessionId: String,
    val type: String,
    val message: String,
    val durationMs: Long? = null,
)

data class HelixSessionSummary(
    val id: String,
    val title: String,
)

data class HelixTeamworkRunUpdate(
    val sessionId: String,
    val status: String,
    val durationMs: Long? = null,
)

/**
 * Parses WebSocket /api/events payloads for background notifications.
 * Pure JVM/org.json helpers so the behavior is covered by unit tests.
 */
object HelixEventParser {
    fun parsePermissionRequest(payload: JSONObject): HelixPermissionRequest? {
        val requestId = payload.optString("requestId").trim()
        val sessionId = payload.optString("sessionId").trim()
        if (requestId.isEmpty() || sessionId.isEmpty()) return null

        val options = mutableListOf<HelixPermissionOption>()
        val array = payload.optJSONArray("options")
        if (array != null) {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val optionId = item.optString("optionId").trim()
                if (optionId.isEmpty()) continue
                options.add(
                    HelixPermissionOption(
                        optionId = optionId,
                        name = item.optString("name").trim(),
                        kind = item.optString("kind").trim(),
                    ),
                )
            }
        }

        val parent = payload.optString("parentSessionId").trim().ifEmpty { null }
        val toolName = payload.optString("toolName").trim().ifEmpty { null }
        return HelixPermissionRequest(
            requestId = requestId,
            sessionId = sessionId,
            parentSessionId = parent,
            title = payload.optString("title").trim(),
            toolName = toolName,
            options = options,
        )
    }

    fun pickPermissionActions(options: List<HelixPermissionOption>): HelixPermissionActions {
        val allow = options.firstOrNull {
            it.kind.lowercase(Locale.ROOT).startsWith("allow")
        } ?: options.firstOrNull {
            val id = it.optionId.lowercase(Locale.ROOT)
            val name = it.name.lowercase(Locale.ROOT)
            id.contains("allow") || name.contains("allow")
        } ?: options.firstOrNull()

        val reject = options.firstOrNull {
            it.kind.lowercase(Locale.ROOT).startsWith("reject")
        } ?: options.firstOrNull {
            val id = it.optionId.lowercase(Locale.ROOT)
            val name = it.name.lowercase(Locale.ROOT)
            id.contains("deny") ||
                id.contains("reject") ||
                name.contains("deny") ||
                name.contains("reject")
        }

        return HelixPermissionActions(
            allowOptionId = allow?.optionId,
            rejectOptionId = reject?.optionId,
        )
    }

    fun parsePromptUpdate(payload: JSONObject): HelixPromptUpdate? {
        val sessionId = payload.optString("session_id").trim()
            .ifEmpty { payload.optString("sessionId").trim() }
        val type = payload.optString("type").trim().lowercase(Locale.ROOT)
        if (sessionId.isEmpty() || type.isEmpty()) return null
        val message = payload.optString("message").trim()
            .ifEmpty { payload.optString("stopReason").trim() }
        val durationMs = optDuration(payload)
        return HelixPromptUpdate(sessionId, type, message, durationMs)
    }

    fun parseSessionUpdated(payload: JSONObject): HelixSessionSummary? {
        val id = payload.optString("id").trim()
        val title = payload.optString("title").trim()
        if (id.isEmpty() || title.isEmpty()) return null
        return HelixSessionSummary(id, title)
    }

    fun parseTeamworkRun(payload: JSONObject): HelixTeamworkRunUpdate? {
        val sessionId = payload.optString("session_id").trim()
            .ifEmpty { payload.optString("sessionId").trim() }
        val status = payload.optString("status").trim().lowercase(Locale.ROOT)
        if (sessionId.isEmpty() || status.isEmpty()) return null
        val durationMs = optDuration(payload) ?: durationFromTimestamps(payload)
        return HelixTeamworkRunUpdate(sessionId, status, durationMs)
    }

    fun isTeamworkWorking(status: String): Boolean = when (status.lowercase(Locale.ROOT)) {
        "planning", "running", "synthesizing" -> true
        else -> false
    }

    private fun optDuration(payload: JSONObject): Long? {
        for (key in listOf("duration_ms", "durationMs")) {
            if (!payload.has(key) || payload.isNull(key)) continue
            val raw = payload.opt(key) ?: continue
            val value = when (raw) {
                is Number -> raw.toLong()
                is String -> raw.trim().toLongOrNull()
                else -> null
            }
            if (value != null && value >= 0L) return value
        }
        return null
    }

    private fun durationFromTimestamps(payload: JSONObject): Long? {
        val createdAt = payload.optString("created_at").trim()
            .ifEmpty { payload.optString("createdAt").trim() }
        val updatedAt = payload.optString("updated_at").trim()
            .ifEmpty { payload.optString("updatedAt").trim() }
        if (createdAt.isEmpty() || updatedAt.isEmpty()) return null
        return try {
            val start = Instant.parse(createdAt)
            val end = Instant.parse(updatedAt)
            Duration.between(start, end).toMillis().coerceAtLeast(0L)
        } catch (_: Exception) {
            null
        }
    }

    fun formatDuration(durationMs: Long): String {
        val safe = durationMs.coerceAtLeast(0L)
        if (safe < 100L) return "<1s"
        if (safe < 10_000L) {
            val tenths = (safe + 50L) / 100L
            if (tenths >= 100L) return "10s"
            return String.format(Locale.US, "%.1fs", tenths / 10.0)
        }
        if (safe < 60_000L) {
            val seconds = (safe + 500L) / 1000L
            return "${seconds}s"
        }
        val totalSeconds = safe / 1000L
        val hours = totalSeconds / 3600L
        val minutes = (totalSeconds % 3600L) / 60L
        val seconds = totalSeconds % 60L
        return if (hours > 0L) {
            String.format(Locale.US, "%dh %02dm %02ds", hours, minutes, seconds)
        } else {
            String.format(Locale.US, "%dm %02ds", minutes, seconds)
        }
    }

    fun formatCompletionBody(
        chatName: String,
        durationMs: Long?,
        failed: Boolean,
        errorMessage: String? = null,
    ): String {
        val name = chatName.trim().ifEmpty { "Helix session" }
        val outcome = if (failed) "response failed" else "response finished"
        val elapsed = durationMs
            ?.takeIf { it >= 0L }
            ?.let { " after ${formatDuration(it)}" }
            .orEmpty()
        val summary = "$name $outcome$elapsed."
        val detail = if (failed) {
            errorMessage?.trim()?.takeIf { it.isNotEmpty() }?.take(180)
        } else {
            null
        }
        return if (detail != null) "$summary $detail" else summary
    }
}
