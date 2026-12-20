package org.schabi.newpipe.derx

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.File

/** Stores a downsampled copy of the user-picked banner image in app-private storage. */
object DerxBanner {
    private const val FILE_NAME = "derx_banner.jpg"
    private const val MAX_WIDTH = 2400

    @JvmStatic
    fun file(ctx: Context) = File(ctx.filesDir, FILE_NAME)

    @JvmStatic
    fun exists(ctx: Context) = file(ctx).let { it.exists() && it.length() > 0 }

    @JvmStatic
    fun clear(ctx: Context) {
        file(ctx).delete()
    }

    @JvmStatic
    fun save(ctx: Context, uri: Uri): Boolean {
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            ctx.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, bounds)
            }
            var sample = 1
            while (bounds.outWidth / sample > MAX_WIDTH) sample *= 2

            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val bitmap = ctx.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, opts)
            } ?: return false

            file(ctx).outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }
            bitmap.recycle()
            true
        } catch (e: Exception) {
            false
        }
    }
}
