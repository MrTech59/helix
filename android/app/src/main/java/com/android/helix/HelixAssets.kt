package com.android.helix

import java.net.URI
import java.net.URLDecoder

object HelixAssets {
    const val HOST = "appassets.androidplatform.net"
    const val BASE_URL = "https://$HOST/"

    fun isAppAssetUrl(url: String): Boolean {
        val uri = try {
            URI(url)
        } catch (_: Exception) {
            return false
        }
        return isAppAssetUrl(uri)
    }

    fun isAppAssetUrl(uri: URI): Boolean =
        uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals(HOST, ignoreCase = true)

    /** Maps a URL path served by WebViewAssetLoader to an APK asset path under www/. */
    fun assetPathForRequest(rawPath: String?): String? {
        val trimmed = rawPath?.trimStart('/')?.takeIf { it.isNotEmpty() } ?: return "www/index.html"
        val decoded = percentDecode(trimmed)
        if (decoded.startsWith("/") || decoded.contains("..") || decoded.contains('\\')) {
            return null
        }
        val normalized = decoded.trimStart('/')
        if (normalized.isEmpty()) return "www/index.html"
        return "www/$normalized"
    }

    /** SPA fallback for extension-less paths; assets with a file extension never fall back. */
    fun fallbackIndexRequest(rawPath: String?): String? {
        val normalized = rawPath?.trimStart('/')?.takeIf { it.isNotEmpty() } ?: return null
        return if (normalized.contains('.')) null else "www/index.html"
    }

    fun mimeTypeFor(assetPath: String?): String {
        val ext = assetPath?.substringAfterLast('.', "")?.lowercase() ?: ""
        return when (ext) {
            "html", "htm" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "ico" -> "image/x-icon"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "wasm" -> "application/wasm"
            "txt", "map" -> "text/plain"
            "mp3" -> "audio/mpeg"
            "wav" -> "audio/wav"
            else -> "application/octet-stream"
        }
    }

    fun isTextAsset(assetPath: String?): Boolean {
        val mime = mimeTypeFor(assetPath)
        return mime.startsWith("text/") ||
            mime in setOf("application/json", "application/manifest+json", "image/svg+xml")
    }

    private fun percentDecode(value: String): String = try {
        URLDecoder.decode(value.replace("+", "%2B"), Charsets.UTF_8.name())
    } catch (_: Exception) {
        value
    }
}
