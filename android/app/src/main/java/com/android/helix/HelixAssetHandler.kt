package com.android.helix

import android.content.res.AssetManager
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.IOException
import java.io.InputStream

/**
 * Serves the bundled Helix web UI from assets/www through WebViewAssetLoader at
 * https://appassets.androidplatform.net/. The HTTPS origin keeps localStorage,
 * Web Crypto, WebSockets over mixed content, and service workers in a secure context.
 */
class HelixAssetHandler(private val assets: AssetManager) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse? {
        val assetPath = HelixAssets.assetPathForRequest(path) ?: return null
        val stream = openAsset(assetPath)
            ?: HelixAssets.fallbackIndexRequest(path)?.let { openAsset(it) }
            ?: return null
        val headers = mapOf(
            "Cache-Control" to "no-cache",
            "X-Content-Type-Options" to "nosniff",
        )
        return WebResourceResponse(
            HelixAssets.mimeTypeFor(assetPath),
            if (HelixAssets.isTextAsset(assetPath)) "utf-8" else null,
            200,
            "OK",
            headers,
            stream,
        )
    }

    private fun openAsset(path: String): InputStream? = try {
        assets.open(path)
    } catch (_: IOException) {
        null
    }
}
