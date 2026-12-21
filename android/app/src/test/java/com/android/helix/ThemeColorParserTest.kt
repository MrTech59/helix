package com.android.helix

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ThemeColorParserTest {
    @Test
    fun parsesRgbColors() {
        assertEquals(0xFF060B14.toInt(), ThemeColorParser.parse("rgb(6, 11, 20)"))
        assertEquals(0xFF060B14.toInt(), ThemeColorParser.parse("rgb(6 11 20)"))
        assertEquals(0xFFFFFFFF.toInt(), ThemeColorParser.parse("rgb(255, 255, 255)"))
    }

    @Test
    fun parsesRgbaColors() {
        assertEquals(0xFF060B14.toInt(), ThemeColorParser.parse("rgba(6, 11, 20, 0.72)"))
        assertEquals(0xFF060B14.toInt(), ThemeColorParser.parse("rgba(6 11 20 / 72%)"))
    }

    @Test
    fun parsesHexColors() {
        assertEquals(0xFF09090B.toInt(), ThemeColorParser.parse("#09090b"))
        assertEquals(0xFFAABBCC.toInt(), ThemeColorParser.parse(" #AABBCC "))
    }

    @Test
    fun clampsOutOfRangeChannels() {
        assertEquals(0xFFFF0000.toInt(), ThemeColorParser.parse("rgb(300, 0, 0)"))
    }

    @Test
    fun rejectsUnsupportedValues() {
        assertNull(ThemeColorParser.parse(null))
        assertNull(ThemeColorParser.parse(""))
        assertNull(ThemeColorParser.parse("transparent"))
        assertNull(ThemeColorParser.parse("hsl(210, 50%, 10%)"))
        assertNull(ThemeColorParser.parse("#fff"))
    }
}
