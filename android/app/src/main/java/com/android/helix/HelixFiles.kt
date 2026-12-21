package com.android.helix

import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Base64
import java.util.Locale

data class DecodedData(val mimeType: String, val bytes: ByteArray)

object HelixFiles {
    const val MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024

    fun sanitizeFileName(rawName: String?, fallback: String = "download"): String {
        val base = (rawName ?: "")
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .trim()
        val cleaned = base
            .replace(Regex("[\\u0000-\\u001F\\\\/:*?\"<>|]"), "_")
            .trim('.', ' ')
        return truncateUtf8(cleaned.ifEmpty { fallback }, 128)
    }

    fun decodeDataUrl(dataUrl: String, maxBytes: Int = MAX_DOWNLOAD_BYTES): DecodedData? {
        val text = dataUrl.trim()
        if (!text.startsWith("data:", ignoreCase = true)) return null
        val comma = text.indexOf(',')
        if (comma < 0) return null

        val header = text.substring(5, comma)
        val parts = header.split(';').map { it.trim() }.filter { it.isNotEmpty() }
        val mime = parts.firstOrNull { it.contains('/') }?.lowercase(Locale.ROOT)
            ?: "application/octet-stream"
        val isBase64 = parts.any { it.equals("base64", ignoreCase = true) }
        val payload = text.substring(comma + 1)

        val bytes = try {
            if (isBase64) {
                Base64.getMimeDecoder().decode(payload)
            } else {
                URLDecoder.decode(payload.replace("+", "%2B"), StandardCharsets.UTF_8.name())
                    .toByteArray(StandardCharsets.UTF_8)
            }
        } catch (_: IllegalArgumentException) {
            return null
        }
        if (bytes.size > maxBytes) return null
        return DecodedData(mime, bytes)
    }

    fun decodeBase64(base64Data: String, maxBytes: Int = MAX_DOWNLOAD_BYTES): ByteArray? {
        val bytes = try {
            Base64.getMimeDecoder().decode(base64Data)
        } catch (_: IllegalArgumentException) {
            return null
        }
        return if (bytes.size > maxBytes) null else bytes
    }

    private fun truncateUtf8(value: String, maxBytes: Int): String {
        if (value.toByteArray(StandardCharsets.UTF_8).size <= maxBytes) return value
        var end = value.length
        while (end > 0 &&
            value.substring(0, end).toByteArray(StandardCharsets.UTF_8).size > maxBytes
        ) {
            end--
            if (end > 0 && value[end - 1].isHighSurrogate()) {
                end--
            }
        }
        return value.substring(0, end)
    }
}
