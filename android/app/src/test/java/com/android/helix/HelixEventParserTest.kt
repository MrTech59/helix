package com.android.helix

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HelixEventParserTest {
    @Test
    fun parsesPermissionRequestAndPicksAllowDenyOptions() {
        val payload = JSONObject()
            .put("requestId", "req-1")
            .put("sessionId", "sess-1")
            .put("title", "Run shell command")
            .put("toolName", "bash")
            .put("options", JSONArray()
                .put(JSONObject().put("optionId", "allow-once").put("name", "Allow once").put("kind", "allow_once"))
                .put(JSONObject().put("optionId", "allow-always").put("name", "Allow always").put("kind", "allow_always"))
                .put(JSONObject().put("optionId", "reject-once").put("name", "Reject").put("kind", "reject_once")))

        val request = HelixEventParser.parsePermissionRequest(payload)!!
        assertEquals("req-1", request.requestId)
        assertEquals("sess-1", request.sessionId)
        assertEquals("Run shell command", request.title)
        assertEquals("bash", request.toolName)
        assertNull(request.parentSessionId)
        assertEquals(3, request.options.size)

        val actions = HelixEventParser.pickPermissionActions(request.options)
        assertEquals("allow-once", actions.allowOptionId)
        assertEquals("reject-once", actions.rejectOptionId)
    }

    @Test
    fun permissionActionSelectionFallsBackToOptionNames() {
        val options = listOf(
            HelixPermissionOption("opt-1", "Deny this request", ""),
            HelixPermissionOption("opt-2", "Allow this request", ""),
        )
        val actions = HelixEventParser.pickPermissionActions(options)
        assertEquals("opt-2", actions.allowOptionId)
        assertEquals("opt-1", actions.rejectOptionId)

        val firstOnly = HelixEventParser.pickPermissionActions(
            listOf(HelixPermissionOption("only", "Proceed", "")),
        )
        assertEquals("only", firstOnly.allowOptionId)
        assertNull(firstOnly.rejectOptionId)
    }

    @Test
    fun rejectsPermissionRequestsWithoutRequestOrSessionId() {
        assertNull(HelixEventParser.parsePermissionRequest(JSONObject().put("requestId", "r")))
        assertNull(HelixEventParser.parsePermissionRequest(JSONObject().put("sessionId", "s")))
    }

    @Test
    fun parsesParentSessionAndPromptUpdates() {
        val parentPayload = JSONObject()
            .put("requestId", "req-2")
            .put("sessionId", "worker-1")
            .put("parentSessionId", "parent-1")
            .put("options", JSONArray())
        val request = HelixEventParser.parsePermissionRequest(parentPayload)!!
        assertEquals("parent-1", request.parentSessionId)

        val stop = HelixEventParser.parsePromptUpdate(
            JSONObject()
                .put("session_id", "sess-1")
                .put("type", "stop")
                .put("stopReason", "end_turn")
                .put("duration_ms", 42_500),
        )!!
        assertEquals("sess-1", stop.sessionId)
        assertEquals("stop", stop.type)
        assertEquals("end_turn", stop.message)
        assertEquals(42_500L, stop.durationMs)

        val error = HelixEventParser.parsePromptUpdate(
            JSONObject().put("session_id", "sess-2").put("type", "error").put("message", "boom"),
        )!!
        assertEquals("error", error.type)
        assertEquals("boom", error.message)

        assertNull(HelixEventParser.parsePromptUpdate(JSONObject().put("type", "delta")))
    }

    @Test
    fun parsesSessionTitlesAndTeamworkRuns() {
        val session = HelixEventParser.parseSessionUpdated(
            JSONObject().put("id", "sess-1").put("title", "Fix build"),
        )!!
        assertEquals(HelixSessionSummary("sess-1", "Fix build"), session)
        assertNull(HelixEventParser.parseSessionUpdated(JSONObject().put("id", "sess-1")))

        val run = HelixEventParser.parseTeamworkRun(
            JSONObject()
                .put("session_id", "sess-3")
                .put("status", "COMPLETED")
                .put("created_at", "2026-01-01T00:00:00Z")
                .put("updated_at", "2026-01-01T00:01:05Z"),
        )!!
        assertEquals("sess-3", run.sessionId)
        assertEquals("completed", run.status)
        assertEquals(65_000L, run.durationMs)

        assertTrue(HelixEventParser.isTeamworkWorking("planning"))
        assertTrue(HelixEventParser.isTeamworkWorking("running"))
        assertTrue(HelixEventParser.isTeamworkWorking("synthesizing"))
        assertFalse(HelixEventParser.isTeamworkWorking("completed"))
        assertFalse(HelixEventParser.isTeamworkWorking("cancelled"))
    }

    @Test
    fun parsesCamelCaseDurationAndRejectsInvalidDurations() {
        val stop = HelixEventParser.parsePromptUpdate(
            JSONObject()
                .put("session_id", "sess-1")
                .put("type", "stop")
                .put("durationMs", "61000"),
        )!!
        assertEquals(61_000L, stop.durationMs)

        val teamwork = HelixEventParser.parseTeamworkRun(
            JSONObject()
                .put("session_id", "sess-2")
                .put("status", "completed")
                .put("durationMs", 3_400),
        )!!
        assertEquals(3_400L, teamwork.durationMs)

        val invalid = HelixEventParser.parsePromptUpdate(
            JSONObject()
                .put("session_id", "sess-1")
                .put("type", "stop")
                .put("duration_ms", -5),
        )!!
        assertNull(invalid.durationMs)
    }

    @Test
    fun formatsDurationsLikeTheFrontend() {
        assertEquals("<1s", HelixEventParser.formatDuration(40))
        assertEquals("0.4s", HelixEventParser.formatDuration(420))
        assertEquals("2.5s", HelixEventParser.formatDuration(2_540))
        assertEquals("10s", HelixEventParser.formatDuration(9_950))
        assertEquals("24s", HelixEventParser.formatDuration(24_200))
        assertEquals("1m 05s", HelixEventParser.formatDuration(65_000))
        assertEquals("1h 02m 03s", HelixEventParser.formatDuration(3_723_000))
    }

    @Test
    fun formatsCompletionBodyWithChatNameAndDuration() {
        assertEquals(
            "Fix build response finished after 24s.",
            HelixEventParser.formatCompletionBody("Fix build", 24_200, failed = false),
        )
        assertEquals(
            "Fix build response finished.",
            HelixEventParser.formatCompletionBody("Fix build", null, failed = false),
        )
        assertEquals(
            "Fix build response failed after 1m 05s. agent crashed",
            HelixEventParser.formatCompletionBody(
                "Fix build",
                65_000,
                failed = true,
                errorMessage = "agent crashed",
            ),
        )
    }
}
