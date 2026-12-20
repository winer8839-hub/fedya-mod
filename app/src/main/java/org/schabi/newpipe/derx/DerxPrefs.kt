package org.schabi.newpipe.derx

import android.content.Context
import androidx.preference.PreferenceManager

/** Preference keys and accessors for Derx Tube features. */
object DerxPrefs {
    const val KEY_HIDE_LIVE = "derx_hide_live"
    const val KEY_YEAR_FILTER = "derx_year_filter"
    const val KEY_YEAR_FROM = "derx_year_from"
    const val KEY_YEAR_TO = "derx_year_to"
    const val KEY_SPRING = "derx_spring"
    const val KEY_BANNER_PICK = "derx_banner_pick"
    const val KEY_BANNER_CLEAR = "derx_banner_clear"

    const val YEAR_MIN = 2015
    const val YEAR_MAX = 2026

    private fun prefs(ctx: Context) = PreferenceManager.getDefaultSharedPreferences(ctx)

    @JvmStatic fun hideLive(ctx: Context) = prefs(ctx).getBoolean(KEY_HIDE_LIVE, false)
    @JvmStatic fun yearFilter(ctx: Context) = prefs(ctx).getBoolean(KEY_YEAR_FILTER, false)
    @JvmStatic fun springEnabled(ctx: Context) = prefs(ctx).getBoolean(KEY_SPRING, true)

    @JvmStatic fun yearFrom(ctx: Context) =
        prefs(ctx).getString(KEY_YEAR_FROM, YEAR_MIN.toString())?.toIntOrNull() ?: YEAR_MIN

    @JvmStatic fun yearTo(ctx: Context) =
        prefs(ctx).getString(KEY_YEAR_TO, YEAR_MAX.toString())?.toIntOrNull() ?: YEAR_MAX
}
