package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Extra gesture primitives (longPressAt & drag) separated from FlowAutomationRunner.kt
 * so core runner stays cleanly under 500 LOC.
 */
class FlowGestureExtrasModule : Module() {
  private fun resolveCoord(value: Double, size: Float, normalized: Boolean): Float =
    if (normalized) (value.toFloat().coerceIn(0f, 1f) * size) else value.toFloat().coerceIn(0f, size)

  private fun dispatch(service: FlowAccessibilityService, path: Path, durationMs: Long): Map<String, Any?> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      return mapOf("ok" to false, "reason" to "api_below_24")
    }
    return try {
      val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
      val ok = service.dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
      if (ok) mapOf("ok" to true) else mapOf("ok" to false, "reason" to "gesture_rejected")
    } catch (err: Throwable) {
      mapOf("ok" to false, "reason" to (err.message ?: "gesture_error"))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowGestureExtras")

    AsyncFunction("longPressAt") { x: Double, y: Double, durationMs: Long?, normalized: Boolean? ->
      val service = FlowAccessibilityService.instance
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "accessibility_disabled")
      val dm = service.resources.displayMetrics
      val norm = normalized ?: true
      val tx = resolveCoord(x, dm.widthPixels.toFloat(), norm)
      val ty = resolveCoord(y, dm.heightPixels.toFloat(), norm)
      val dur = (durationMs ?: 700L).coerceIn(300L, 3000L)
      val path = Path().apply { moveTo(tx, ty) }
      return@AsyncFunction dispatch(service, path, dur)
    }

    AsyncFunction("drag") { startX: Double, startY: Double, endX: Double, endY: Double, durationMs: Long?, normalized: Boolean? ->
      val service = FlowAccessibilityService.instance
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "accessibility_disabled")
      val dm = service.resources.displayMetrics
      val w = dm.widthPixels.toFloat()
      val h = dm.heightPixels.toFloat()
      val norm = normalized ?: true
      val x1 = resolveCoord(startX, w, norm)
      val y1 = resolveCoord(startY, h, norm)
      val x2 = resolveCoord(endX, w, norm)
      val y2 = resolveCoord(endY, h, norm)
      val dur = (durationMs ?: 600L).coerceIn(200L, 3000L)
      val path = Path().apply {
        moveTo(x1, y1)
        lineTo(x2, y2)
      }
      return@AsyncFunction dispatch(service, path, dur)
    }
  }
}
