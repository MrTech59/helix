package com.android.helix

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HelixAssetsTest {
    @Test
    fun mapsRootAndEmptyPathsToIndexHtml() {
        assertEquals("www/index.html", HelixAssets.assetPathForRequest(null))
        assertEquals("www/index.html", HelixAssets.assetPathForRequest(""))
        assertEquals("www/index.html", HelixAssets.assetPathForRequest("/"))
    }

    @Test
    fun mapsAssetPathsUnderWww() {
        assertEquals(
            "www/assets/index-abc123.js",
            HelixAssets.assetPathForRequest("/assets/index-abc123.js"),
        )
        assertEquals("www/sw.js", HelixAssets.assetPathForRequest("sw.js"))
        assertEquals(
            "www/icon-192.png",
            HelixAssets.assetPathForRequest("/icon-192.png"),
        )
    }

    @Test
    fun rejectsPathTraversalAttempts() {
        assertNull(HelixAssets.assetPathForRequest("../secret.txt"))
        assertNull(HelixAssets.assetPathForRequest("/assets/../../secret.txt"))
        assertNull(HelixAssets.assetPathForRequest("%2e%2e%2fsecret.txt"))
        assertNull(HelixAssets.assetPathForRequest("assets\\secret.txt"))
        assertNull(HelixAssets.assetPathForRequest("/%2fetc/passwd"))
    }

    @Test
    fun fallsBackToIndexOnlyForExtensionlessSpaPaths() {
        assertEquals("www/index.html", HelixAssets.fallbackIndexRequest("/sessions/abc"))
        assertNull(HelixAssets.fallbackIndexRequest("/assets/missing.js"))
        assertNull(HelixAssets.fallbackIndexRequest("/"))
    }

    @Test
    fun resolvesCommonMimeTypes() {
        assertEquals("text/html", HelixAssets.mimeTypeFor("www/index.html"))
        assertEquals("text/javascript", HelixAssets.mimeTypeFor("www/assets/app.js"))
        assertEquals("text/javascript", HelixAssets.mimeTypeFor("www/assets/app.mjs"))
        assertEquals("text/css", HelixAssets.mimeTypeFor("www/assets/app.css"))
        assertEquals(
            "application/manifest+json",
            HelixAssets.mimeTypeFor("www/manifest.webmanifest"),
        )
        assertEquals("image/svg+xml", HelixAssets.mimeTypeFor("www/helix-icon.svg"))
        assertEquals("image/png", HelixAssets.mimeTypeFor("www/icon-512.png"))
        assertEquals("font/woff2", HelixAssets.mimeTypeFor("www/font.woff2"))
        assertEquals("application/wasm", HelixAssets.mimeTypeFor("www/model.wasm"))
        assertEquals(
            "application/octet-stream",
            HelixAssets.mimeTypeFor("www/file.unknown"),
        )
    }

    @Test
    fun identifiesTextAssetsForUtf8Encoding() {
        assertTrue(HelixAssets.isTextAsset("www/index.html"))
        assertTrue(HelixAssets.isTextAsset("www/assets/app.js"))
        assertTrue(HelixAssets.isTextAsset("www/manifest.webmanifest"))
        assertTrue(HelixAssets.isTextAsset("www/helix-icon.svg"))
        assertFalse(HelixAssets.isTextAsset("www/icon-512.png"))
        assertFalse(HelixAssets.isTextAsset("www/font.woff2"))
    }

    @Test
    fun recognizesOnlySecureAppAssetOrigins() {
        assertTrue(HelixAssets.isAppAssetUrl("https://appassets.androidplatform.net/"))
        assertTrue(
            HelixAssets.isAppAssetUrl("https://appassets.androidplatform.net/assets/app.js?v=1"),
        )
        assertFalse(HelixAssets.isAppAssetUrl("http://appassets.androidplatform.net/"))
        assertFalse(HelixAssets.isAppAssetUrl("https://example.com/"))
        assertFalse(HelixAssets.isAppAssetUrl("not-a-url"))
    }
}
