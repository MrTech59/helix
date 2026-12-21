package com.android.helix

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PairingUriTest {
    @Test
    fun parsesHttpPairingUrlFromQrCode() {
        val target = PairingUri.parseScanned("http://192.168.1.10:7878/?pair=ABCD-1234")
        assertEquals(PairingTarget("http://192.168.1.10:7878", "ABCD-1234"), target)
    }

    @Test
    fun parsesHttpsPairingUrlWithoutPort() {
        val target = PairingUri.parseScanned("https://helix-box.tailnet.ts.net/?pair=wxyz-9999")
        assertEquals(PairingTarget("https://helix-box.tailnet.ts.net", "WXYZ-9999"), target)
    }

    @Test
    fun prefersExplicitUrlParameterOverOrigin() {
        val target = PairingUri.parseScanned(
            "https://public.example/?pair=ABCD-1234&url=http%3A%2F%2F10.0.0.5%3A7878%2F",
        )
        assertEquals(PairingTarget("http://10.0.0.5:7878", "ABCD-1234"), target)
    }

    @Test
    fun parsesSchemeLessHostPortPayload() {
        val target = PairingUri.parseScanned("10.0.0.5:7878/?pair=ABCD-1234")
        assertEquals(PairingTarget("http://10.0.0.5:7878", "ABCD-1234"), target)
    }

    @Test
    fun parsesRawPairingCode() {
        assertEquals(
            PairingTarget(null, "ABCD-1234"),
            PairingUri.parseScanned(" abcd-1234 "),
        )
    }

    @Test
    fun parsesHelixDeepLink() {
        val target = PairingUri.parseScanned(
            "helix://pair?url=http%3A%2F%2F100.64.0.10%3A7878&code=ABCD-1234",
        )
        assertEquals(PairingTarget("http://100.64.0.10:7878", "ABCD-1234"), target)
    }

    @Test
    fun parsesHelixDeepLinkWithPairParameter() {
        val target = PairingUri.parseScanned(
            "helix://pair?url=http://100.64.0.10:7878/&pair=ABCD-1234",
        )
        assertEquals(PairingTarget("http://100.64.0.10:7878", "ABCD-1234"), target)
    }

    @Test
    fun parsesHelixDeepLinkWithoutServerUrl() {
        val target = PairingUri.parseScanned("helix://pair?code=ABCD-1234")
        assertEquals(PairingTarget(null, "ABCD-1234"), target)
    }

    @Test
    fun parsesIpv6Origin() {
        val target = PairingUri.parseScanned("http://[::1]:7878/?pair=ABCD-1234")
        assertEquals(PairingTarget("http://[::1]:7878", "ABCD-1234"), target)
    }

    @Test
    fun rejectsUnrelatedPayloads() {
        assertNull(PairingUri.parseScanned(""))
        assertNull(PairingUri.parseScanned("not a pairing code"))
        assertNull(PairingUri.parseScanned("https://example.com/"))
        assertNull(PairingUri.parseScanned("helix://other?pair=ABCD-1234"))
    }

    @Test
    fun buildsAppUrlWithEncodedParameters() {
        val url = PairingUri.buildAppUrl(
            PairingTarget("http://10.0.0.5:7878", "ABCD-1234"),
        )
        assertEquals(
            "https://appassets.androidplatform.net/?url=http%3A%2F%2F10.0.0.5%3A7878&pair=ABCD-1234",
            url,
        )
    }

    @Test
    fun normalizesServerUrls() {
        assertEquals("http://host:7878", PairingUri.normalizeServerUrl(" http://host:7878/ "))
        assertEquals("https://host", PairingUri.normalizeServerUrl("https://host///"))
        assertEquals("http://100.64.0.10:7878", PairingUri.normalizeServerUrl("100.64.0.10:7878/"))
        assertEquals(
            "http://box.tailnet.ts.net:7878",
            PairingUri.normalizeServerUrl("http://box.tailnet.ts.net:7878/?pair=ABCD-1234"),
        )
        assertNull(PairingUri.normalizeServerUrl(""))
        assertNull(PairingUri.normalizeServerUrl("ftp://host"))
        assertNull(PairingUri.normalizeServerUrl("not a url"))
    }

    @Test
    fun parsesHelixDeepLinkWithSchemeLessUrl() {
        val target = PairingUri.parseScanned(
            "helix://pair?url=100.64.0.10%3A7878&code=ABCD-1234",
        )
        assertEquals(PairingTarget("http://100.64.0.10:7878", "ABCD-1234"), target)
    }
}
