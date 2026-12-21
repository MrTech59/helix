package com.android.helix

import java.net.URI
import java.net.URISyntaxException
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale

data class PairingTarget(val serverUrl: String?, val code: String)

/**
 * Parses helix-server pairing URLs, QR payloads, and helix://pair deep links without
 * depending on Android framework classes so the logic can be unit tested on the JVM.
 */
object PairingUri {
    private const val ASSET_BASE_URL = "https://appassets.androidplatform.net/"
    private val RAW_CODE_PATTERN = Regex("^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$")

    fun parseScanned(raw: String): PairingTarget? {
        val text = raw.trim()
        if (text.isEmpty()) return null
        if (RAW_CODE_PATTERN.matches(text)) {
            return PairingTarget(null, normalizeCode(text))
        }
        val candidate = when {
            text.startsWith("http://", ignoreCase = true) ||
                text.startsWith("https://", ignoreCase = true) ||
                text.startsWith("helix://", ignoreCase = true) -> text
            text.contains("pair=") -> "http://$text"
            else -> return null
        }
        return parseUri(candidate)
    }

    fun parseUri(raw: String): PairingTarget? {
        val uri = try {
            URI(raw.trim())
        } catch (_: URISyntaxException) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "http" && scheme != "https" && scheme != "helix") return null
        if (scheme == "helix" && !uri.host.equals("pair", ignoreCase = true)) return null

        val params = parseQuery(uri.rawQuery)
        val rawCode = (params["pair"] ?: params["code"])?.trim().orEmpty()
        if (rawCode.isEmpty()) return null

        val explicitUrl = params["url"]?.let { normalizeServerUrl(it) }
        val derivedUrl = when {
            explicitUrl != null -> explicitUrl
            scheme == "http" || scheme == "https" -> normalizedOrigin(uri, scheme)
            else -> null
        }
        return PairingTarget(derivedUrl, normalizeCode(rawCode))
    }

    fun normalizeCode(code: String): String = code.trim().uppercase(Locale.ROOT)

    fun normalizeServerUrl(url: String): String? {
        val trimmed = url.trim().trimEnd('/')
        if (trimmed.isEmpty()) return null
        val candidate = if (trimmed.contains("://")) trimmed else "http://$trimmed"
        val uri = try {
            URI(candidate)
        } catch (_: URISyntaxException) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "http" && scheme != "https") return null
        if (uri.host.isNullOrBlank()) return null
        return normalizedOrigin(uri, scheme)
    }

    fun buildAppUrl(target: PairingTarget, baseUrl: String = ASSET_BASE_URL): String {
        val base = baseUrl.trimEnd('/') + "/"
        val params = mutableListOf<String>()
        target.serverUrl?.let { params.add("url=" + encodeQueryValue(it)) }
        params.add("pair=" + encodeQueryValue(target.code))
        return "$base?${params.joinToString("&")}"
    }

    private fun normalizedOrigin(uri: URI, scheme: String): String? {
        val rawHost = uri.host ?: return null
        if (rawHost.isBlank()) return null
        val host = if (rawHost.contains(':') && !rawHost.startsWith("[")) "[$rawHost]" else rawHost
        val port = if (uri.port > 0) ":${uri.port}" else ""
        return "$scheme://$host$port"
    }

    private fun parseQuery(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrBlank()) return emptyMap()
        val result = LinkedHashMap<String, String>()
        for (part in rawQuery.split('&')) {
            if (part.isEmpty()) continue
            val idx = part.indexOf('=')
            val rawKey = if (idx >= 0) part.substring(0, idx) else part
            val rawValue = if (idx >= 0) part.substring(idx + 1) else ""
            val key = decode(rawKey)
            val value = decode(rawValue)
            if (key.isNotEmpty() && !result.containsKey(key)) {
                result[key] = value
            }
        }
        return result
    }

    private fun decode(value: String): String = try {
        URLDecoder.decode(value, StandardCharsets.UTF_8.name())
    } catch (_: IllegalArgumentException) {
        value
    }

    private fun encodeQueryValue(value: String): String =
        URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")
}
