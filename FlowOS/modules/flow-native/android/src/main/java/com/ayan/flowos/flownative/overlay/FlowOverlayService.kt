package com.ayan.flowos.flownative.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/**
 * Lightweight WindowManager overlay manager:
 * - Dark-glass status pill with live in-place caption updates & red Stop button
 * - Non-touchable highlight ring for guided tutorials
 * - Siri/Gemini-style glowing FlowOrbView with spring glide & tap ripple
 */
object FlowOverlayService {
  private const val TAG = "FlowOverlay"
  private val mainHandler = Handler(Looper.getMainLooper())
  private var windowManager: WindowManager? = null

  private var pillView: View? = null
  private var pillTextView: TextView? = null
  private var highlightView: View? = null
  private var orbContainer: FlowOrbView? = null
  private var orbParams: WindowManager.LayoutParams? = null
  private var orbSizePx = 0
  private var orbMoveAnim: ValueAnimator? = null
  private var restX = 0
  private var restY = 0
  private var hasRestPos = false

  @Volatile var onStopPressed: (() -> Unit)? = null

  private fun canOverlay(context: Context): Boolean {
    val allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
    if (!allowed) Log.w(TAG, "canDrawOverlays=false — cannot show overlay")
    return allowed
  }

  private fun overlayWindowType(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

  private fun dp(context: Context, value: Int): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), context.resources.displayMetrics).roundToInt()

  private fun removeSafe(view: View?) {
    view ?: return
    try { windowManager?.removeView(view) } catch (_: Throwable) {}
  }

  /** Shows or updates the top dark-glass status pill in-place (zero flicker). */
  fun showStatusPill(context: Context, text: String): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      try {
        val wm = (windowManager ?: context.getSystemService(Context.WINDOW_SERVICE) as WindowManager)
          .also { windowManager = it }

        // In-place update prevents WindowManager remove/re-add flicker
        val existingText = pillTextView
        if (pillView != null && existingText != null) {
          existingText.text = text
          return@post
        }

        val container = LinearLayout(context).apply {
          orientation = LinearLayout.HORIZONTAL
          gravity = Gravity.CENTER_VERTICAL
          setPadding(dp(context, 14), dp(context, 8), dp(context, 10), dp(context, 8))
          background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(context, 999).toFloat()
            setColor(Color.argb(220, 10, 14, 26)) // rgba(10,14,26,0.86)
            setStroke(dp(context, 1), Color.argb(130, 0, 229, 255))
          }
          elevation = dp(context, 8).toFloat()
        }

        val label = TextView(context).apply {
          this.text = text
          setTextColor(Color.parseColor("#E6F7FF"))
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
          maxLines = 1
          setPadding(0, 0, dp(context, 10), 0)
        }

        val stopBtn = TextView(context).apply {
          this.text = "Stop"
          setTextColor(Color.WHITE)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
          setPadding(dp(context, 10), dp(context, 4), dp(context, 10), dp(context, 4))
          background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(context, 999).toFloat()
            setColor(Color.parseColor("#EF4444"))
          }
          setOnClickListener {
            try { onStopPressed?.invoke() } catch (_: Throwable) {}
          }
        }

        container.addView(label)
        container.addView(stopBtn)

        val params = WindowManager.LayoutParams(
          WindowManager.LayoutParams.WRAP_CONTENT,
          WindowManager.LayoutParams.WRAP_CONTENT,
          overlayWindowType(),
          WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
          PixelFormat.TRANSLUCENT
        ).apply {
          gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
          y = dp(context, 38)
        }

        wm.addView(container, params)
        pillView = container
        pillTextView = label
      } catch (err: Throwable) {
        Log.w(TAG, "showStatusPill failed: ${err.message}")
      }
    }
    return true
  }

  fun hideOverlay() {
    mainHandler.post {
      removeSafe(pillView)
      pillView = null
      pillTextView = null
    }
  }

  fun showHighlight(
    context: Context,
    x: Double,
    y: Double,
    radiusPx: Int = 64,
    label: String? = null,
    normalized: Boolean = true
  ): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      try {
        removeSafe(highlightView)
        highlightView = null
        val wm = (windowManager ?: context.getSystemService(Context.WINDOW_SERVICE) as WindowManager)
          .also { windowManager = it }

        val dm = context.resources.displayMetrics
        val cx = if (normalized) (x.coerceIn(0.0, 1.0) * dm.widthPixels).roundToInt() else x.roundToInt()
        val cy = if (normalized) (y.coerceIn(0.0, 1.0) * dm.heightPixels).roundToInt() else y.roundToInt()
        val r = radiusPx.coerceIn(24, 220)

        val wrapper = FrameLayout(context)
        val ring = View(context).apply {
          background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.argb(38, 0, 229, 255))
            setStroke(dp(context, 3), Color.parseColor("#00E5FF"))
          }
        }
        wrapper.addView(ring, FrameLayout.LayoutParams(r * 2, r * 2, Gravity.CENTER_HORIZONTAL or Gravity.TOP))

        if (!label.isNullOrBlank()) {
          val tip = TextView(context).apply {
            this.text = label
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(dp(context, 8), dp(context, 3), dp(context, 8), dp(context, 3))
            background = GradientDrawable().apply {
              shape = GradientDrawable.RECTANGLE
              cornerRadius = dp(context, 999).toFloat()
              setColor(Color.argb(220, 10, 14, 26))
            }
          }
          wrapper.addView(
            tip,
            FrameLayout.LayoutParams(
              FrameLayout.LayoutParams.WRAP_CONTENT,
              FrameLayout.LayoutParams.WRAP_CONTENT,
              Gravity.CENTER_HORIZONTAL or Gravity.TOP
            ).apply { topMargin = r * 2 + dp(context, 6) }
          )
        }

        val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
          WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
          WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        val params = WindowManager.LayoutParams(
          WindowManager.LayoutParams.WRAP_CONTENT,
          WindowManager.LayoutParams.WRAP_CONTENT,
          overlayWindowType(),
          flags,
          PixelFormat.TRANSLUCENT
        ).apply {
          gravity = Gravity.TOP or Gravity.START
          this.x = (cx - r).coerceAtLeast(0)
          this.y = (cy - r).coerceAtLeast(0)
        }
        wm.addView(wrapper, params)
        highlightView = wrapper
      } catch (err: Throwable) {
        Log.w(TAG, "showHighlight failed: ${err.message}")
      }
    }
    return true
  }

  fun clearHighlight() {
    mainHandler.post {
      removeSafe(highlightView)
      highlightView = null
    }
  }

  /** Shows or updates the glowing 54dp FlowOrbView floating orb. */
  fun showMascot(
    context: Context,
    x: Double = 0.5,
    y: Double = 0.88,
    sizeDp: Int = 54,
    state: String = "idle",
    normalized: Boolean = true
  ): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      try {
        val wm = (windowManager ?: context.getSystemService(Context.WINDOW_SERVICE) as WindowManager)
          .also { windowManager = it }
        val dm = context.resources.displayMetrics
        val sizePx = dp(context, sizeDp.coerceIn(40, 120))
        val targetX = if (normalized) (x.coerceIn(0.0, 1.0) * dm.widthPixels).roundToInt() - sizePx / 2 else x.roundToInt() - sizePx / 2
        val targetY = if (normalized) (y.coerceIn(0.0, 1.0) * dm.heightPixels).roundToInt() - sizePx / 2 else y.roundToInt() - sizePx / 2

        val existing = orbContainer
        if (existing != null) {
          existing.setOrbState(state)
          return@post
        }

        val orb = FlowOrbView(context).apply {
          setOrbState(state)
        }
        val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
          WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
          WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        val params = WindowManager.LayoutParams(
          sizePx,
          sizePx,
          overlayWindowType(),
          flags,
          PixelFormat.TRANSLUCENT
        ).apply {
          gravity = Gravity.TOP or Gravity.START
          this.x = targetX.coerceIn(0, (dm.widthPixels - sizePx).coerceAtLeast(0))
          this.y = targetY.coerceIn(0, (dm.heightPixels - sizePx).coerceAtLeast(0))
        }
        wm.addView(orb, params)
        orbContainer = orb
        orbParams = params
        orbSizePx = sizePx
        restX = params.x
        restY = params.y
        hasRestPos = true
      } catch (err: Throwable) {
        Log.w(TAG, "showMascot failed: ${err.message}")
      }
    }
    return true
  }

  /** Glides the orb smoothly to target (x, y), pulses a tap ripple, then glides back to rest. */
  fun moveMascotTo(
    context: Context,
    x: Double,
    y: Double,
    durationMs: Long = 420L,
    tapPulse: Boolean = true,
    normalized: Boolean = true
  ): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      val orb = orbContainer ?: run {
        showMascot(context, x, y, 54, "idle", normalized)
        return@post
      }
      val params = orbParams ?: return@post
      val wm = windowManager ?: return@post
      val dm = context.resources.displayMetrics
      val endX = (if (normalized) (x.coerceIn(0.0, 1.0) * dm.widthPixels).roundToInt() else x.roundToInt()) - orbSizePx / 2
      val endY = (if (normalized) (y.coerceIn(0.0, 1.0) * dm.heightPixels).roundToInt() else y.roundToInt()) - orbSizePx / 2

      glideTo(wm, orb, params, endX, endY, durationMs.coerceIn(150L, 1500L)) {
        if (tapPulse) orb.triggerTapRipple()
        if (hasRestPos) {
          mainHandler.postDelayed({
            if (orbContainer === orb) {
              glideTo(wm, orb, params, restX, restY, 520L, null)
            }
          }, 520L)
        }
      }
    }
    return true
  }

  private fun glideTo(
    wm: WindowManager,
    orb: FlowOrbView,
    params: WindowManager.LayoutParams,
    endX: Int,
    endY: Int,
    durationMs: Long,
    onArrive: (() -> Unit)?
  ) {
    try { orbMoveAnim?.cancel() } catch (_: Throwable) {}
    val startX = params.x
    val startY = params.y
    orbMoveAnim = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = durationMs
      interpolator = OvershootInterpolator(1.1f)
      addUpdateListener { anim ->
        val f = anim.animatedValue as Float
        params.x = (startX + (endX - startX) * f).roundToInt()
        params.y = (startY + (endY - startY) * f).roundToInt()
        try { wm.updateViewLayout(orb, params) } catch (_: Throwable) {}
      }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) {
          onArrive?.invoke()
        }
      })
      start()
    }
  }

  fun hideMascot() {
    mainHandler.post {
      try { orbMoveAnim?.cancel() } catch (_: Throwable) {}
      orbMoveAnim = null
      orbContainer?.cleanup()
      removeSafe(orbContainer)
      orbContainer = null
      orbParams = null
      hasRestPos = false
    }
  }

  fun destroy() {
    hideOverlay()
    clearHighlight()
    hideMascot()
    onStopPressed = null
  }
}
