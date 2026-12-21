package com.android.helix

import android.content.Context
import org.json.JSONObject

/**
 * Native copy of the active remote backend used by [HelixEventService] while
 * the WebView is not in the foreground.
 */
data class HelixBackgroundConfig(
    val backendId: String,
    val url: String,
    val fallbackUrl: String?,
    val token: String,
    val deviceId: String,
) {
    fun urls(): List<String> {
        val result = mutableListOf<String>()
        for (raw in listOf(url, fallbackUrl)) {
            val normalized = PairingUri.normalizeServerUrl(raw ?: "") ?: continue
            if (!result.contains(normalized)) {
                result.add(normalized)
            }
        }
        return result
    }

    companion object {
        private const val PREFS_NAME = "helix_android_prefs"
        private const val KEY_ENABLED = "bg_enabled"
        private const val KEY_BACKEND_ID = "bg_backend_id"
        private const val KEY_URL = "bg_url"
        private const val KEY_FALLBACK_URL = "bg_fallback_url"
        private const val KEY_TOKEN = "bg_token"
        private const val KEY_DEVICE_ID = "bg_device_id"

        fun fromJson(raw: String?): HelixBackgroundConfig? {
            if (raw.isNullOrBlank()) return null
            val obj = try {
                JSONObject(raw)
            } catch (_: Exception) {
                return null
            }
            if (!obj.optBoolean("enabled", true)) return null
            val url = PairingUri.normalizeServerUrl(obj.optString("url")) ?: return null
            val fallback = PairingUri.normalizeServerUrl(obj.optString("fallbackUrl"))
                ?.takeIf { it != url }
            val token = obj.optString("token").trim().ifEmpty { return null }
            val deviceId = obj.optString("deviceId").trim().ifEmpty { return null }
            val backendId = obj.optString("backendId").trim()
            return HelixBackgroundConfig(backendId, url, fallback, token, deviceId)
        }

        fun load(context: Context): HelixBackgroundConfig? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            if (!prefs.getBoolean(KEY_ENABLED, false)) return null
            val backendId = prefs.getString(KEY_BACKEND_ID, "") ?: ""
            val url = PairingUri.normalizeServerUrl(prefs.getString(KEY_URL, "") ?: "")
                ?: return null
            val fallback = PairingUri.normalizeServerUrl(
                prefs.getString(KEY_FALLBACK_URL, "") ?: "",
            )?.takeIf { it != url }
            val token = prefs.getString(KEY_TOKEN, "")?.trim().orEmpty()
            if (token.isEmpty()) return null
            val deviceId = prefs.getString(KEY_DEVICE_ID, "")?.trim().orEmpty()
            if (deviceId.isEmpty()) return null
            return HelixBackgroundConfig(backendId, url, fallback, token, deviceId)
        }

        fun save(context: Context, config: HelixBackgroundConfig?) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            if (config == null) {
                prefs.edit()
                    .putBoolean(KEY_ENABLED, false)
                    .remove(KEY_BACKEND_ID)
                    .remove(KEY_URL)
                    .remove(KEY_FALLBACK_URL)
                    .remove(KEY_TOKEN)
                    .remove(KEY_DEVICE_ID)
                    .apply()
                return
            }
            val primary = PairingUri.normalizeServerUrl(config.url) ?: return
            val fallback = PairingUri.normalizeServerUrl(config.fallbackUrl ?: "")
                ?.takeIf { it != primary }
                ?: ""
            prefs.edit()
                .putBoolean(KEY_ENABLED, true)
                .putString(KEY_BACKEND_ID, config.backendId)
                .putString(KEY_URL, primary)
                .putString(KEY_FALLBACK_URL, fallback)
                .putString(KEY_TOKEN, config.token)
                .putString(KEY_DEVICE_ID, config.deviceId)
                .apply()
        }

        fun clear(context: Context) {
            save(context, null)
        }
    }
}
