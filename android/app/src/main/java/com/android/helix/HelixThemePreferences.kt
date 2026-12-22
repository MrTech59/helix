package com.android.helix

import android.content.Context

/** Native copy of the last web theme so cold starts avoid a mismatched flash. */
data class HelixSavedTheme(val dark: Boolean, val color: Int)

object HelixThemePreferences {
    private const val PREFS_NAME = "helix_android_prefs"
    private const val KEY_THEME_DARK = "theme_dark"
    private const val KEY_THEME_COLOR = "theme_color"

    fun load(context: Context): HelixSavedTheme? {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.contains(KEY_THEME_COLOR)) return null
        val color = prefs.getInt(KEY_THEME_COLOR, 0)
        if (color == 0) return null
        return HelixSavedTheme(
            dark = prefs.getBoolean(KEY_THEME_DARK, true),
            color = color,
        )
    }

    fun save(context: Context, dark: Boolean, color: Int) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_THEME_DARK, dark)
            .putInt(KEY_THEME_COLOR, color)
            .apply()
    }
}
