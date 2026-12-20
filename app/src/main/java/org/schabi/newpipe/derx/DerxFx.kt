package org.schabi.newpipe.derx

import android.annotation.SuppressLint
import android.view.MotionEvent
import android.view.View
import android.view.animation.Interpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp

/** Damped-spring interpolator: overshoots the target and settles with a bounce. */
class SpringInterpolator(
    private val damping: Float = 5.5f,
    private val oscillations: Float = 1.6f
) : Interpolator {
    override fun getInterpolation(t: Float): Float {
        if (t >= 1f) return 1f
        return 1f - exp(-damping * t) * cos(2f * PI.toFloat() * oscillations * t)
    }
}

/** Spring-style press and appear effects used across item lists. */
object DerxFx {
    private val spring = SpringInterpolator()
    private const val PRESS_SCALE = 0.95f
    private const val DURATION = 450L

    @JvmStatic
    @SuppressLint("ClickableViewAccessibility")
    fun applyPress(view: View) {
        view.setOnTouchListener { v, e ->
            if (DerxPrefs.springEnabled(v.context)) {
                when (e.actionMasked) {
                    MotionEvent.ACTION_DOWN ->
                        v.animate().scaleX(PRESS_SCALE).scaleY(PRESS_SCALE)
                            .setDuration(120).setInterpolator(null).start()
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                        v.animate().scaleX(1f).scaleY(1f)
                            .setDuration(DURATION).setInterpolator(spring).start()
                }
            }
            false // never consume: clicks and long-presses keep working
        }
    }

    /** Slides and fades a freshly bound item in with a spring. */
    @JvmStatic
    fun appear(view: View) {
        if (!DerxPrefs.springEnabled(view.context)) return
        view.alpha = 0f
        view.translationY = 56f
        view.animate().alpha(1f).translationY(0f)
            .setDuration(DURATION + 150).setInterpolator(spring).start()
    }
}
