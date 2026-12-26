package com.ayan.flowos.flownative.overlay

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import org.json.JSONArray
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Full-screen non-touchable Skydive annotation canvas:
 * - circle, box, arrow, label shapes with custom color & ttlMs auto-expire
 * - animated virtual pointer with tap ripple
 * - action-pause countdown banner
 */
object FlowAnnotationOverlay {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var windowManager: WindowManager? = null
  private var canvasView: AnnotationCanvasView? = null
  private var clearRunnable: Runnable? = null
  private var pointerAnim: ValueAnimator? = null
  private var bannerTimer: Runnable? = null

  private data class Shape(
    val type: String,
    val x: Float,
    val y: Float,
    val x2: Float,
    val y2: Float,
    val radius: Float,
    val label: String,
    val color: Int
  )

  private fun canDraw(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

  private fun overlayType(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

  private fun ensureAttached(context: Context): AnnotationCanvasView? {
    if (!canDraw(context)) return null
    val appCtx = context.applicationContext
    val existing = canvasView
    if (existing != null) return existing
    val wm = windowManager ?: (appCtx.getSystemService(Context.WINDOW_SERVICE) as WindowManager).also { windowManager = it }
    val view = AnnotationCanvasView(appCtx)
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
      overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
        WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
      PixelFormat.TRANSLUCENT
    )
    return try {
      wm.addView(view, params)
      canvasView = view
      view
    } catch (_: Throwable) {
      null
    }
  }

  private fun parseColor(raw: String?, fallback: Int = Color.parseColor("#22D3EE")): Int =
    if (raw.isNullOrBlank()) fallback
    else try { Color.parseColor(raw.trim()) } catch (_: Throwable) { fallback }

  private fun resolve(v: Double, max: Float, normalized: Boolean): Float =
    if (normalized) (v.toFloat().coerceIn(0f, 1f) * max) else v.toFloat()

  fun showAnnotations(context: Context, jsonArray: String): Boolean {
    mainHandler.post {
      val view = ensureAttached(context) ?: return@post
      val dm = context.resources.displayMetrics
      val w = dm.widthPixels.toFloat()
      val h = dm.heightPixels.toFloat()
      val parsed = mutableListOf<Shape>()
      var maxTtl = 4500L
      try {
        val arr = JSONArray(jsonArray)
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          val norm = obj.optBoolean("normalized", true)
          val type = obj.optString("type", "circle").trim().lowercase()
          val color = parseColor(obj.optString("color", ""))
          val ttl = obj.optLong("ttlMs", 4500L)
          if (ttl > maxTtl) maxTtl = ttl
          parsed.add(
            Shape(
              type = type,
              x = resolve(obj.optDouble("x", 0.5), w, norm),
              y = resolve(obj.optDouble("y", 0.5), h, norm),
              x2 = resolve(obj.optDouble("x2", obj.optDouble("width", 0.2)), w, norm),
              y2 = resolve(obj.optDouble("y2", obj.optDouble("height", 0.08)), h, norm),
              radius = (obj.optDouble("radius", 48.0).toFloat() * dm.density / 2f).coerceIn(18f, 220f),
              label = obj.optString("label", "").trim(),
              color = color
            )
          )
        }
      } catch (_: Throwable) {
        return@post
      }
      view.shapes = parsed
      view.invalidate()
      scheduleClear(maxTtl.coerceIn(500L, 20000L))
    }
    return canDraw(context)
  }

  fun animatePointer(
    context: Context,
    fromX: Double,
    fromY: Double,
    toX: Double,
    toY: Double,
    durationMs: Long,
    showTapRipple: Boolean,
    normalized: Boolean = true
  ): Boolean {
    mainHandler.post {
      val view = ensureAttached(context) ?: return@post
      val dm = context.resources.displayMetrics
      val sx = resolve(fromX, dm.widthPixels.toFloat(), normalized)
      val sy = resolve(fromY, dm.heightPixels.toFloat(), normalized)
      val ex = resolve(toX, dm.widthPixels.toFloat(), normalized)
      val ey = resolve(toY, dm.heightPixels.toFloat(), normalized)
      try { pointerAnim?.cancel() } catch (_: Throwable) {}
      view.pointerActive = true
      view.rippleProgress = 0f
      pointerAnim = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = durationMs.coerceIn(150L, 3000L)
        interpolator = DecelerateInterpolator()
        addUpdateListener { a ->
          val t = a.animatedValue as Float
          view.pointerX = sx + (ex - sx) * t
          view.pointerY = sy + (ey - sy) * t
          if (showTapRipple && t > 0.78f) {
            view.rippleProgress = ((t - 0.78f) / 0.22f).coerceIn(0f, 1f)
          }
          view.invalidate()
        }
        start()
      }
      scheduleClear(durationMs.coerceIn(150L, 3000L) + 900L)
    }
    return canDraw(context)
  }

  fun showActionPauseBanner(context: Context, text: String, countdownMs: Long): Boolean {
    mainHandler.post {
      val view = ensureAttached(context) ?: return@post
      val safeMs = countdownMs.coerceIn(500L, 30000L)
      val endAt = System.currentTimeMillis() + safeMs
      bannerTimer?.let { mainHandler.removeCallbacks(it) }
      val ticker = object : Runnable {
        override fun run() {
          val remain = ((endAt - System.currentTimeMillis()).coerceAtLeast(0L) + 999L) / 1000L
          view.bannerText = if (remain > 0L) "$text (${remain}s)" else ""
          view.invalidate()
          if (remain > 0L) {
            mainHandler.postDelayed(this, 250L)
          } else {
            bannerTimer = null
            maybeDetach()
          }
        }
      }
      bannerTimer = ticker
      ticker.run()
    }
    return canDraw(context)
  }

  fun clearAnnotations() {
    mainHandler.post {
      clearRunnable?.let { mainHandler.removeCallbacks(it) }
      clearRunnable = null
      bannerTimer?.let { mainHandler.removeCallbacks(it) }
      bannerTimer = null
      try { pointerAnim?.cancel() } catch (_: Throwable) {}
      pointerAnim = null
      canvasView?.let { v ->
        try { windowManager?.removeViewImmediate(v) } catch (_: Throwable) {}
      }
      canvasView = null
    }
  }

  private fun scheduleClear(delayMs: Long) {
    clearRunnable?.let { mainHandler.removeCallbacks(it) }
    val r = Runnable {
      clearRunnable = null
      val v = canvasView ?: return@Runnable
      v.shapes = emptyList()
      v.pointerActive = false
      v.rippleProgress = 0f
      v.invalidate()
      maybeDetach()
    }
    clearRunnable = r
    mainHandler.postDelayed(r, delayMs)
  }

  private fun maybeDetach() {
    val v = canvasView ?: return
    if (v.shapes.isEmpty() && !v.pointerActive && v.bannerText.isEmpty()) {
      try { windowManager?.removeViewImmediate(v) } catch (_: Throwable) {}
      canvasView = null
    }
  }

  private class AnnotationCanvasView(context: Context) : View(context) {
    var shapes: List<Shape> = emptyList()
    var pointerActive = false
    var pointerX = 0f
    var pointerY = 0f
    var rippleProgress = 0f
    var bannerText = ""

    private val d = resources.displayMetrics.density
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 3f * d }
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 13f * d; isFakeBoldText = true }
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(215, 8, 16, 30) }
    private val rect = RectF()
    private val arrowPath = Path()

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      for (s in shapes) {
        strokePaint.color = s.color
        when (s.type) {
          "box" -> {
            rect.set(min(s.x, s.x2), min(s.y, s.y2), maxOf(s.x, s.x2), maxOf(s.y, s.y2))
            if (rect.width() < 8f) rect.inset(-40f * d, -22f * d)
            canvas.drawRoundRect(rect, 14f * d, 14f * d, strokePaint)
          }
          "arrow" -> drawArrow(canvas, s.x, s.y, s.x2, s.y2, s.color)
          "circle" -> canvas.drawCircle(s.x, s.y, s.radius, strokePaint)
        }
        if (s.label.isNotEmpty()) drawBadge(canvas, s.x, (s.y - s.radius - 10f * d).coerceAtLeast(36f * d), s.label, s.color)
      }
      if (pointerActive) {
        if (rippleProgress > 0f) {
          strokePaint.color = Color.argb(((1f - rippleProgress) * 230).toInt(), 34, 211, 238)
          canvas.drawCircle(pointerX, pointerY, (12f + rippleProgress * 34f) * d, strokePaint)
        }
        fillPaint.color = Color.argb(220, 34, 211, 238)
        canvas.drawCircle(pointerX, pointerY, 9f * d, fillPaint)
        strokePaint.color = Color.WHITE
        canvas.drawCircle(pointerX, pointerY, 9f * d, strokePaint)
      }
      if (bannerText.isNotEmpty()) {
        drawBadge(canvas, width / 2f, 54f * d, bannerText, Color.parseColor("#F59E0B"))
      }
    }

    private fun drawArrow(c: Canvas, x1: Float, y1: Float, x2: Float, y2: Float, color: Int) {
      strokePaint.color = color
      c.drawLine(x1, y1, x2, y2, strokePaint)
      val angle = atan2((y2 - y1).toDouble(), (x2 - x1).toDouble())
      val len = 14f * d
      arrowPath.reset()
      arrowPath.moveTo(x2, y2)
      arrowPath.lineTo((x2 - len * cos(angle - 0.5)).toFloat(), (y2 - len * sin(angle - 0.5)).toFloat())
      arrowPath.lineTo((x2 - len * cos(angle + 0.5)).toFloat(), (y2 - len * sin(angle + 0.5)).toFloat())
      arrowPath.close()
      fillPaint.color = color
      c.drawPath(arrowPath, fillPaint)
    }

    private fun drawBadge(c: Canvas, cx: Float, cy: Float, label: String, border: Int) {
      val tw = textPaint.measureText(label)
      val padX = 12f * d
      val h = 28f * d
      val left = (cx - tw / 2f - padX).coerceIn(10f * d, (width - tw - padX * 2f - 10f * d).coerceAtLeast(10f * d))
      rect.set(left, cy - h / 2f, left + tw + padX * 2f, cy + h / 2f)
      c.drawRoundRect(rect, 999f, 999f, bgPaint)
      strokePaint.color = border
      strokePaint.strokeWidth = 1.5f * d
      c.drawRoundRect(rect, 999f, 999f, strokePaint)
      strokePaint.strokeWidth = 3f * d
      c.drawText(label, rect.left + padX, rect.centerY() + 4.5f * d, textPaint)
    }
  }
}
