package com.ayan.flowos.flownative.overlay

import android.animation.ObjectAnimator
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
import kotlin.math.min

/**
 * Hardware-accelerated Siri/Gemini-style glowing translucent orb view.
 * Supports 4 distinct states: "idle", "listening", "thinking", "speaking".
 */
class FlowOrbView(context: Context) : View(context) {
  private val density = context.resources.displayMetrics.density
  private val dp = { v: Float -> v * density }

  private val bloomPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
  }
  private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.argb(120, 255, 255, 255)
  }
  private val ripplePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    color = Color.parseColor("#00E5FF")
  }
  private val ringBounds = RectF()
  private val shaderMatrix = Matrix()
  private var sweepShader: SweepGradient? = null

  private var currentState = "idle"
  private var sweepAngle = 0f
  private var pulseFraction = 0f
  private var tapRippleFraction = -1f

  private var stateAnimator: ValueAnimator? = null
  private var spinAnimator: ValueAnimator? = null
  private var floatAnimator: ObjectAnimator? = null
  private var tapRippleAnimator: ValueAnimator? = null

  init {
    setLayerType(LAYER_TYPE_HARDWARE, null)
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    val cx = w / 2f
    val cy = h / 2f
    val coreR = min(w, h) * 0.30f

    bloomPaint.shader = RadialGradient(
      cx, cy, min(w, h) * 0.48f,
      intArrayOf(
        Color.argb(135, 0, 229, 255),
        Color.argb(70, 59, 130, 246),
        Color.argb(25, 139, 92, 246),
        Color.TRANSPARENT
      ),
      floatArrayOf(0f, 0.45f, 0.72f, 1f),
      Shader.TileMode.CLAMP
    )

    sweepShader = SweepGradient(
      cx, cy,
      intArrayOf(
        Color.parseColor("#00E5FF"),
        Color.parseColor("#3B82F6"),
        Color.parseColor("#8B5CF6"),
        Color.parseColor("#00E5FF")
      ),
      null
    )
    ringPaint.shader = sweepShader
    ringPaint.strokeWidth = dp(3.2f)
    val ringInset = (min(w, h) / 2f) - coreR - dp(2f)
    ringBounds.set(ringInset, ringInset, w - ringInset, h - ringInset)

    corePaint.shader = RadialGradient(
      cx - coreR * 0.2f, cy - coreR * 0.25f, coreR * 1.25f,
      intArrayOf(
        Color.argb(245, 224, 247, 255),
        Color.argb(225, 0, 198, 255),
        Color.argb(215, 59, 130, 246),
        Color.argb(220, 109, 40, 217)
      ),
      floatArrayOf(0f, 0.35f, 0.72f, 1f),
      Shader.TileMode.CLAMP
    )
  }

  fun setOrbState(state: String) {
    val next = state.trim().lowercase()
    if (next == currentState && (stateAnimator != null || spinAnimator != null || floatAnimator != null)) return
    currentState = next
    cancelLoopAnimators()
    scaleX = 1f
    scaleY = 1f
    alpha = 1f
    translationY = 0f
    pulseFraction = 0f

    when (currentState) {
      "listening" -> {
        stateAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
          duration = 1000L
          repeatCount = ValueAnimator.INFINITE
          interpolator = DecelerateInterpolator()
          addUpdateListener {
            pulseFraction = it.animatedValue as Float
            invalidate()
          }
          start()
        }
        startSpin(2400L)
      }
      "thinking" -> {
        startSpin(900L)
        floatAnimator = ObjectAnimator.ofFloat(this, ALPHA, 1f, 0.72f).apply {
          duration = 650L
          repeatCount = ValueAnimator.INFINITE
          repeatMode = ValueAnimator.REVERSE
          start()
        }
      }
      "speaking" -> {
        startSpin(1400L)
        floatAnimator = ObjectAnimator.ofPropertyValuesHolder(
          this,
          PropertyValuesHolder.ofFloat(SCALE_X, 0.94f, 1.18f),
          PropertyValuesHolder.ofFloat(SCALE_Y, 0.94f, 1.18f)
        ).apply {
          duration = 280L
          repeatCount = ValueAnimator.INFINITE
          repeatMode = ValueAnimator.REVERSE
          start()
        }
      }
      else -> {
        startSpin(4200L)
        val floatPx = dp(5f)
        floatAnimator = ObjectAnimator.ofPropertyValuesHolder(
          this,
          PropertyValuesHolder.ofFloat(TRANSLATION_Y, -floatPx, floatPx),
          PropertyValuesHolder.ofFloat(SCALE_X, 0.97f, 1.03f),
          PropertyValuesHolder.ofFloat(SCALE_Y, 0.97f, 1.03f)
        ).apply {
          duration = 1600L
          repeatCount = ValueAnimator.INFINITE
          repeatMode = ValueAnimator.REVERSE
          interpolator = AccelerateDecelerateInterpolator()
          start()
        }
      }
    }
  }

  private fun startSpin(durationMs: Long) {
    spinAnimator = ValueAnimator.ofFloat(0f, 360f).apply {
      duration = durationMs
      repeatCount = ValueAnimator.INFINITE
      interpolator = LinearInterpolator()
      addUpdateListener {
        sweepAngle = it.animatedValue as Float
        invalidate()
      }
      start()
    }
  }

  fun triggerTapRipple() {
    try { tapRippleAnimator?.cancel() } catch (_: Throwable) {}
    tapRippleAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 460L
      interpolator = DecelerateInterpolator()
      addUpdateListener {
        tapRippleFraction = it.animatedValue as Float
        invalidate()
      }
      addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) {
          tapRippleFraction = -1f
          invalidate()
        }
      })
      start()
    }
  }

  override fun onDraw(canvas: Canvas) {
    val cx = width / 2f
    val cy = height / 2f
    val baseR = min(width, height) * 0.30f

    // 1. Ambient outer bloom
    canvas.drawCircle(cx, cy, min(width, height) * 0.48f, bloomPaint)

    // 2. Listening expanding ripple ring
    if (currentState == "listening") {
      val r = baseR + dp(14f) * pulseFraction
      ripplePaint.strokeWidth = dp(2.4f) * (1f - pulseFraction * 0.6f)
      ripplePaint.alpha = ((1f - pulseFraction) * 210).toInt().coerceIn(0, 255)
      canvas.drawCircle(cx, cy, r, ripplePaint)
    }

    // 3. Rotating sweep gradient ring
    sweepShader?.let {
      shaderMatrix.setRotate(sweepAngle, cx, cy)
      it.setLocalMatrix(shaderMatrix)
      canvas.drawArc(ringBounds, 0f, 360f, false, ringPaint)
    }

    // 4. Inner glass core + top specular glint
    canvas.drawCircle(cx, cy, baseR, corePaint)
    canvas.drawCircle(cx - baseR * 0.28f, cy - baseR * 0.30f, baseR * 0.26f, specularPaint)

    // 5. Arrival tap ripple ring
    if (tapRippleFraction in 0f..1f) {
      val r = baseR + dp(18f) * tapRippleFraction
      ripplePaint.strokeWidth = dp(3.0f) * (1f - tapRippleFraction * 0.7f)
      ripplePaint.alpha = ((1f - tapRippleFraction) * 240).toInt().coerceIn(0, 255)
      canvas.drawCircle(cx, cy, r, ripplePaint)
    }
  }

  private fun cancelLoopAnimators() {
    try { stateAnimator?.cancel() } catch (_: Throwable) {}
    try { spinAnimator?.cancel() } catch (_: Throwable) {}
    try { floatAnimator?.cancel() } catch (_: Throwable) {}
    stateAnimator = null
    spinAnimator = null
    floatAnimator = null
  }

  fun cleanup() {
    cancelLoopAnimators()
    try { tapRippleAnimator?.cancel() } catch (_: Throwable) {}
    tapRippleAnimator = null
  }

  override fun onDetachedFromWindow() {
    cleanup()
    super.onDetachedFromWindow()
  }
}
