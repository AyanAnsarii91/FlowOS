package com.ayan.flowos.flownative.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.animation.AccelerateDecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Lightweight programmatic WindowManager overlay controller supporting:
 * 1) A compact floating status pill with a clickable "Stop" button.
 * 2) A non-touchable translucent highlight ring + optional tooltip label.
 */
object FlowOverlayService {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var windowManager: WindowManager? = null
  private var pillView: View? = null
  private var highlightView: View? = null
  private var mascotView: View? = null
  private var mascotParams: WindowManager.LayoutParams? = null
  private var mascotSizePx: Int = 0
  private var mascotStateAnim: Animator? = null
  private var mascotMoveAnim: ValueAnimator? = null
  private var mascotBounceAnim: Animator? = null

  @Volatile
  var onStopPressed: (() -> Unit)? = null

  private fun canOverlay(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

  private fun overlayWindowType(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

  private fun dp(context: Context, value: Int): Int =
    TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value.toFloat(),
      context.resources.displayMetrics
    ).toInt()

  private fun removeSafe(view: View?) {
    if (view == null) return
    try {
      windowManager?.removeView(view)
    } catch (_: Throwable) {
      // Safe ignore if already detached
    }
  }

  fun showStatusPill(context: Context, text: String): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      try {
        val wm = (windowManager ?: context.getSystemService(Context.WINDOW_SERVICE) as WindowManager)
          .also { windowManager = it }
        removeSafe(pillView)

        val bg = GradientDrawable().apply {
          shape = GradientDrawable.RECTANGLE
          cornerRadius = dp(context, 24).toFloat()
          setColor(Color.parseColor("#E60F172A"))
          setStroke(dp(context, 1), Color.parseColor("#8038BDF8"))
        }

        val container = LinearLayout(context).apply {
          orientation = LinearLayout.HORIZONTAL
          gravity = Gravity.CENTER_VERTICAL
          background = bg
          setPadding(dp(context, 14), dp(context, 8), dp(context, 10), dp(context, 8))
        }

        val label = TextView(context).apply {
          this.text = text.ifBlank { "FlowOS Active" }
          setTextColor(Color.parseColor("#F1F5F9"))
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        }

        val stopBg = GradientDrawable().apply {
          shape = GradientDrawable.RECTANGLE
          cornerRadius = dp(context, 14).toFloat()
          setColor(Color.parseColor("#33EF4444"))
        }
        val stopBtn = TextView(context).apply {
          this.text = "Stop"
          setTextColor(Color.parseColor("#FCA5A5"))
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
          background = stopBg
          setPadding(dp(context, 10), dp(context, 4), dp(context, 10), dp(context, 4))
          setOnClickListener {
            hideOverlay()
            try { onStopPressed?.invoke() } catch (_: Throwable) {}
          }
        }

        val spacer = View(context).apply {
          layoutParams = LinearLayout.LayoutParams(dp(context, 10), 1)
        }

        container.addView(label)
        container.addView(spacer)
        container.addView(stopBtn)

        val params = WindowManager.LayoutParams(
          WindowManager.LayoutParams.WRAP_CONTENT,
          WindowManager.LayoutParams.WRAP_CONTENT,
          overlayWindowType(),
          WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
          PixelFormat.TRANSLUCENT
        ).apply {
          gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
          y = dp(context, 44)
        }

        wm.addView(container, params)
        pillView = container
      } catch (_: Throwable) {
        pillView = null
      }
    }
    return true
  }

  fun hideOverlay() {
    mainHandler.post {
      removeSafe(pillView)
      pillView = null
    }
  }

  fun showHighlight(
    context: Context,
    x: Double,
    y: Double,
    radiusPx: Int,
    label: String?,
    normalized: Boolean
  ): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      try {
        val wm = (windowManager ?: context.getSystemService(Context.WINDOW_SERVICE) as WindowManager)
          .also { windowManager = it }
        removeSafe(highlightView)

        val dm = context.resources.displayMetrics
        val cx = (if (normalized) x.coerceIn(0.0, 1.0) * dm.widthPixels else x).toInt()
        val cy = (if (normalized) y.coerceIn(0.0, 1.0) * dm.heightPixels else y).toInt()
        val r = radiusPx.coerceIn(24, 240)
        val size = r * 2

        val root = FrameLayout(context)
        val ringBg = GradientDrawable().apply {
          shape = GradientDrawable.OVAL
          setColor(Color.parseColor("#2238BDF8"))
          setStroke(dp(context, 3), Color.parseColor("#CC38BDF8"))
        }
        val ring = View(context).apply {
          background = ringBg
          layoutParams = FrameLayout.LayoutParams(size, size).apply {
            gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP
          }
        }
        root.addView(ring)

        if (!label.isNullOrBlank()) {
          val tipBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(context, 10).toFloat()
            setColor(Color.parseColor("#E60F172A"))
          }
          val tip = TextView(context).apply {
            text = label.trim()
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            background = tipBg
            setPadding(dp(context, 8), dp(context, 3), dp(context, 8), dp(context, 3))
            layoutParams = FrameLayout.LayoutParams(
              FrameLayout.LayoutParams.WRAP_CONTENT,
              FrameLayout.LayoutParams.WRAP_CONTENT
            ).apply {
              gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP
              topMargin = size + dp(context, 4)
            }
          }
          root.addView(tip)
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

        wm.addView(root, params)
        highlightView = root
      } catch (_: Throwable) {
        highlightView = null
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

  private fun cancelMascotAnimators() {
    try { mascotStateAnim?.cancel() } catch (_: Throwable) {}
    try { mascotMoveAnim?.cancel() } catch (_: Throwable) {}
    try { mascotBounceAnim?.cancel() } catch (_: Throwable) {}
    mascotStateAnim = null
    mascotMoveAnim = null
    mascotBounceAnim = null
  }

  private fun applyMascotStateAnimation(view: View, state: String) {
    try { mascotStateAnim?.cancel() } catch (_: Throwable) {}
    mascotStateAnim = null
    view.scaleX = 1f
    view.scaleY = 1f
    view.alpha = 1f
    view.translationY = 0f

    mascotStateAnim = when (state.trim().lowercase()) {
      "thinking" -> ObjectAnimator.ofPropertyValuesHolder(
        view,
        PropertyValuesHolder.ofFloat(View.ALPHA, 1f, 0.68f),
        PropertyValuesHolder.ofFloat(View.SCALE_X, 1f, 1.08f),
        PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f, 1.08f)
      ).apply {
        duration = 680L
        repeatCount = ValueAnimator.INFINITE
        repeatMode = ValueAnimator.REVERSE
        start()
      }
      "speaking" -> ObjectAnimator.ofPropertyValuesHolder(
        view,
        PropertyValuesHolder.ofFloat(View.SCALE_X, 0.96f, 1.14f),
        PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.96f, 1.14f)
      ).apply {
        duration = 280L
        repeatCount = ValueAnimator.INFINITE
        repeatMode = ValueAnimator.REVERSE
        start()
      }
      else -> ObjectAnimator.ofPropertyValuesHolder(
        view,
        PropertyValuesHolder.ofFloat(View.TRANSLATION_Y, -6f, 6f),
        PropertyValuesHolder.ofFloat(View.SCALE_X, 0.98f, 1.03f),
        PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.98f, 1.03f)
      ).apply {
        duration = 1400L
        repeatCount = ValueAnimator.INFINITE
        repeatMode = ValueAnimator.REVERSE
        interpolator = AccelerateDecelerateInterpolator()
        start()
      }
    }
  }

  private fun triggerTapBounce(view: View) {
    try { mascotBounceAnim?.cancel() } catch (_: Throwable) {}
    mascotBounceAnim = ObjectAnimator.ofPropertyValuesHolder(
      view,
      PropertyValuesHolder.ofFloat(View.SCALE_X, 1.0f, 0.82f, 1.15f, 1.0f),
      PropertyValuesHolder.ofFloat(View.SCALE_Y, 1.0f, 0.82f, 1.15f, 1.0f)
    ).apply {
      duration = 320L
      start()
    }
  }

  fun showMascot(
    context: Context,
    x: Double,
    y: Double,
    sizeDp: Int,
    state: String,
    normalized: Boolean
  ): Boolean {
    if (!canOverlay(context)) return false
    mainHandler.post {
      try {
        val wm = (windowManager ?: context.getSystemService(Context.WINDOW_SERVICE) as WindowManager)
          .also { windowManager = it }
        cancelMascotAnimators()
        removeSafe(mascotView)

        val dm = context.resources.displayMetrics
        val sizePx = dp(context, sizeDp.coerceIn(32, 96))
        mascotSizePx = sizePx
        val cx = (if (normalized) x.coerceIn(0.0, 1.0) * dm.widthPixels else x).toInt()
        val cy = (if (normalized) y.coerceIn(0.0, 1.0) * dm.heightPixels else y).toInt()

        val outerBg = GradientDrawable().apply {
          shape = GradientDrawable.OVAL
          setColor(Color.parseColor("#E60F172A"))
          setStroke(dp(context, 2), Color.parseColor("#CC38BDF8"))
        }
        val frame = FrameLayout(context).apply {
          background = outerBg
          setPadding(dp(context, 4), dp(context, 4), dp(context, 4), dp(context, 4))
        }
        val iconRes = context.applicationInfo.icon
        val img = ImageView(context).apply {
          if (iconRes != 0) setImageResource(iconRes)
          else setImageResource(android.R.drawable.sym_def_app_icon)
          scaleType = ImageView.ScaleType.CENTER_CROP
          layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
          )
        }
        frame.addView(img)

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
          this.x = (cx - sizePx / 2).coerceAtLeast(0)
          this.y = (cy - sizePx / 2).coerceAtLeast(0)
        }

        wm.addView(frame, params)
        mascotView = frame
        mascotParams = params
        applyMascotStateAnimation(frame, state)
      } catch (_: Throwable) {
        mascotView = null
        mascotParams = null
      }
    }
    return true
  }

  fun moveMascotTo(
    context: Context,
    x: Double,
    y: Double,
    durationMs: Long,
    tapPulse: Boolean,
    normalized: Boolean
  ): Boolean {
    val view = mascotView ?: return false
    val params = mascotParams ?: return false
    val wm = windowManager ?: return false
    mainHandler.post {
      try {
        mascotMoveAnim?.cancel()
        val dm = context.resources.displayMetrics
        val half = mascotSizePx / 2
        val targetX = ((if (normalized) x.coerceIn(0.0, 1.0) * dm.widthPixels else x).toInt() - half).coerceAtLeast(0)
        val targetY = ((if (normalized) y.coerceIn(0.0, 1.0) * dm.heightPixels else y).toInt() - half).coerceAtLeast(0)
        val startX = params.x
        val startY = params.y
        val safeDur = durationMs.coerceIn(150L, 1200L)

        mascotMoveAnim = ValueAnimator.ofFloat(0f, 1f).apply {
          duration = safeDur
          interpolator = AccelerateDecelerateInterpolator()
          addUpdateListener { anim ->
            val f = anim.animatedValue as Float
            params.x = (startX + (targetX - startX) * f).toInt()
            params.y = (startY + (targetY - startY) * f).toInt()
            try { wm.updateViewLayout(view, params) } catch (_: Throwable) {}
          }
          addListener(object : AnimatorListenerAdapter() {
            override fun onAnimationEnd(animation: Animator) {
              if (tapPulse && mascotView === view) triggerTapBounce(view)
            }
          })
          start()
        }
      } catch (_: Throwable) {
        // Safe ignore
      }
    }
    return true
  }

  fun hideMascot() {
    mainHandler.post {
      cancelMascotAnimators()
      removeSafe(mascotView)
      mascotView = null
      mascotParams = null
    }
  }

  fun destroy() {
    hideOverlay()
    clearHighlight()
    hideMascot()
    onStopPressed = null
  }
}
