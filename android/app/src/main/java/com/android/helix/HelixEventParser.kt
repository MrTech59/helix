package com.android.helix

import org.json.JSONObject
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
)

data class HelixSessionSummary(
    val id: String,
    val title: String,
)

data class HelixTeamworkRunUpdate(
    val sessionId: String,
    val status: String,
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
        return HelixPromptUpdate(sessionId, type, message)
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
        return HelixTeamworkRunUpdate(sessionId, status)
    }

    fun isTeamworkWorking(status: String): Boolean = when (status.lowercase(Locale.ROOT)) {
        "planning", "running", "synthesizing" -> true
        else -> false
    }
}
