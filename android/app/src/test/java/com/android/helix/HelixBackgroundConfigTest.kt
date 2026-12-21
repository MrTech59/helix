package com.android.helix

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HelixBackgroundConfigTest {
    @Test
    fun parsesEnabledConfigAndNormalizesUrls() {
        val config = HelixBackgroundConfig.fromJson(
            """
            {
              "enabled": true,
              "backendId": "remote-1",
              "url": "192.168.3.182:7878/",
              "fallbackUrl": "https://helix.tail721264.ts.net/",
              "token": "tok-123",
              "deviceId": "dev-1"
            }
            """.trimIndent(),
        )!!
        assertEquals("remote-1", config.backendId)
        assertEquals("http://192.168.3.182:7878", config.url)
        assertEquals("https://helix.tail721264.ts.net", config.fallbackUrl)
        assertEquals(
            listOf("http://192.168.3.182:7878", "https://helix.tail721264.ts.net"),
            config.urls(),
        )
    }

    @Test
    fun deduplicatesFallbackAndSkipsInvalidConfigs() {
        val config = HelixBackgroundConfig.fromJson(
            """
            {
              "enabled": true,
              "url": "http://100.64.0.10:7878/",
              "fallbackUrl": "http://100.64.0.10:7878",
              "token": "tok",
              "deviceId": "dev"
            }
            """.trimIndent(),
        )!!
        assertEquals(listOf("http://100.64.0.10:7878"), config.urls())
        assertNull(config.fallbackUrl)

        assertNull(HelixBackgroundConfig.fromJson(null))
        assertNull(HelixBackgroundConfig.fromJson("not-json"))
        assertNull(
            HelixBackgroundConfig.fromJson(
                """{"enabled":false,"url":"http://host:7878","token":"t","deviceId":"d"}""",
            ),
        )
        assertNull(
            HelixBackgroundConfig.fromJson(
                """{"enabled":true,"url":"http://host:7878","token":"","deviceId":"d"}""",
            ),
        )
        assertNull(
            HelixBackgroundConfig.fromJson(
                """{"enabled":true,"url":"http://host:7878","token":"t","deviceId":""}""",
            ),
        )
    }
}
