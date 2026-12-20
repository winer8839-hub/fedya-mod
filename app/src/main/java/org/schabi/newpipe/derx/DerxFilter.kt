package org.schabi.newpipe.derx

import android.content.Context
import java.time.OffsetDateTime
import org.schabi.newpipe.extractor.InfoItem
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import org.schabi.newpipe.extractor.stream.StreamType

/** Hides live streams and videos outside the chosen year range. */
object DerxFilter {

    private fun isLive(type: StreamType) =
        type == StreamType.LIVE_STREAM ||
            type == StreamType.AUDIO_LIVE_STREAM ||
            type == StreamType.POST_LIVE_STREAM ||
            type == StreamType.POST_LIVE_AUDIO_STREAM

    /** Items without a known upload date are always kept. */
    @JvmStatic
    fun keep(ctx: Context, type: StreamType, uploaded: OffsetDateTime?): Boolean {
        if (DerxPrefs.hideLive(ctx) && isLive(type)) return false
        if (DerxPrefs.yearFilter(ctx) && uploaded != null) {
            val from = minOf(DerxPrefs.yearFrom(ctx), DerxPrefs.yearTo(ctx))
            val to = maxOf(DerxPrefs.yearFrom(ctx), DerxPrefs.yearTo(ctx))
            if (uploaded.year !in from..to) return false
        }
        return true
    }

    @JvmStatic
    fun keep(ctx: Context, item: InfoItem): Boolean {
        if (item !is StreamInfoItem) return true
        return keep(ctx, item.streamType, item.uploadDate?.offsetDateTime())
    }

    @JvmStatic
    fun <T : InfoItem> filter(ctx: Context, items: List<T>): List<T> {
        if (!DerxPrefs.hideLive(ctx) && !DerxPrefs.yearFilter(ctx)) return items
        return items.filter { keep(ctx, it) }
    }
}
