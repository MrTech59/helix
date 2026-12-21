package com.android.helix

object ThemeColorParser {
    private val HEX = Regex("^#([0-9a-fA-F]{6})$")
    private val RGB = Regex(
        "^rgba?\\(\\s*(\\d{1,3})\\s*[,\\s]\\s*(\\d{1,3})\\s*[,\\s]\\s*(\\d{1,3})(?:\\s*[,/]\\s*[0-9.]+%?)?\\s*\\)$",
    )

    /** Parses a CSS rgb()/rgba()/#rrggbb color into an opaque ARGB int. */
    fun parse(css: String?): Int? {
        val text = css?.trim() ?: return null
        HEX.matchEntire(text)?.let { match ->
            return (0xFF shl 24) or match.groupValues[1].toInt(16)
        }
        val match = RGB.matchEntire(text) ?: return null
        val r = match.groupValues[1].toInt().coerceIn(0, 255)
        val g = match.groupValues[2].toInt().coerceIn(0, 255)
        val b = match.groupValues[3].toInt().coerceIn(0, 255)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }
}
