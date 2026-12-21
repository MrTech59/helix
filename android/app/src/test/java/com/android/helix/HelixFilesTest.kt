package com.android.helix

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HelixFilesTest {
    @Test
    fun sanitizesDownloadFileNames() {
        assertEquals("report.pdf", HelixFiles.sanitizeFileName("../../report.pdf"))
        assertEquals("report.pdf", HelixFiles.sanitizeFileName("C:\\temp\\report.pdf"))
        assertEquals("a_b_c_.txt", HelixFiles.sanitizeFileName("a:b*c?.txt"))
        assertEquals("download", HelixFiles.sanitizeFileName("  ...  "))
        assertEquals("download", HelixFiles.sanitizeFileName(null))
        assertEquals(128, HelixFiles.sanitizeFileName("x".repeat(300)).length)
    }

    @Test
    fun decodesBase64DataUrls() {
        val decoded = HelixFiles.decodeDataUrl("data:text/plain;base64,SGVsbG8=")
        assertEquals("text/plain", decoded?.mimeType)
        assertArrayEquals("Hello".toByteArray(), decoded?.bytes)
    }

    @Test
    fun decodesDataUrlsWithMimeParameters() {
        val decoded = HelixFiles.decodeDataUrl(
            "data:application/json;charset=utf-8;base64,eyJhIjoxfQ==",
        )
        assertEquals("application/json", decoded?.mimeType)
        assertEquals("{\"a\":1}", decoded?.bytes?.toString(Charsets.UTF_8))
    }

    @Test
    fun decodesPercentEncodedTextDataUrls() {
        val decoded = HelixFiles.decodeDataUrl("data:text/plain,hello%20world+plus")
        assertEquals("text/plain", decoded?.mimeType)
        assertEquals("hello world+plus", decoded?.bytes?.toString(Charsets.UTF_8))
    }

    @Test
    fun truncatesLongUnicodeFileNamesWithinByteLimit() {
        val name = HelixFiles.sanitizeFileName("😀".repeat(80) + ".txt")
        assertTrue(name.toByteArray(Charsets.UTF_8).size <= 128)
        assertEquals(name, HelixFiles.sanitizeFileName(name))
        assertEquals("download", HelixFiles.sanitizeFileName(" "))
    }

    @Test
    fun defaultsMissingMimeTypeToOctetStream() {
        val decoded = HelixFiles.decodeDataUrl("data:;base64,SGVsbG8=")
        assertEquals("application/octet-stream", decoded?.mimeType)
    }

    @Test
    fun rejectsInvalidOrOversizedDataUrls() {
        assertNull(HelixFiles.decodeDataUrl("not-a-data-url"))
        assertNull(HelixFiles.decodeDataUrl("data:text/plain;base64"))
        assertNull(HelixFiles.decodeDataUrl("data:text/plain;base64,a"))
        assertNull(HelixFiles.decodeDataUrl("data:text/plain;base64,SGVsbG8=", maxBytes = 4))
    }

    @Test
    fun decodesRawBase64AndEnforcesLimit() {
        assertArrayEquals("Hello".toByteArray(), HelixFiles.decodeBase64("SGVsbG8="))
        assertNull(HelixFiles.decodeBase64("a"))
        assertNull(HelixFiles.decodeBase64("SGVsbG8=", maxBytes = 4))
    }
}
