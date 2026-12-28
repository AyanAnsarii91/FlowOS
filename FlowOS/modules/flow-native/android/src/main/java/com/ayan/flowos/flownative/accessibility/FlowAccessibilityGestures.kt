package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import org.json.JSONArray
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Universal Accessibility gesture primitives (< 280L):
 * - longPressAt(x, y, holdMs) for multi-image / context-menu selection
 * - dragFromTo(x1, y1, x2, y2, durationMs) for smooth swipe / drag-select
 * - batchTapSequence(pointsJson, delayMs) with immediate touch-override/panic abort
 * - clickNodeById(nodeId) & clickNearestClickable(x, y)
 */
object FlowAccessibilityGestures {
  fun longPressAt(
    service: FlowAccessibilityService,
    x: Float,
    y: Float,
    holdMs: Long = 600L,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val settled = AtomicBoolean(false)
    val settle: (Map<String, Any?>) -> Unit = { p -> if (settled.compareAndSet(false, true)) callback(p) }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      settle(mapOf("ok" to false, "reason" to "api_below_24"))
      return
    }
    val safeHold = holdMs.coerceIn(300L, 2500L)
    val path = Path().apply { moveTo(x, y) }
    val stroke = GestureDescription.StrokeDescription(path, 0L, safeHold)
    service.markAutomatedGestureStart()
    val accepted = service.dispatchGesture(
      GestureDescription.Builder().addStroke(stroke).build(),
      object : AccessibilityService.GestureResultCallback() {
        override fun onCompleted(gestureDescription: GestureDescription?) {
          service.markAutomatedGestureEnd()
          settle(mapOf("ok" to true, "completed" to true, "holdMs" to safeHold))
        }
        override fun onCancelled(gestureDescription: GestureDescription?) {
          service.markAutomatedGestureEnd()
          settle(mapOf("ok" to false, "completed" to false, "cancelled" to true, "reason" to "long_press_cancelled"))
        }
      },
      null
    )
    if (!accepted) {
      service.markAutomatedGestureEnd()
      settle(mapOf("ok" to false, "completed" to false, "reason" to "dispatch_rejected"))
    }
  }

  fun dragFromTo(
    service: FlowAccessibilityService,
    x1: Float,
    y1: Float,
    x2: Float,
    y2: Float,
    durationMs: Long = 450L,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val settled = AtomicBoolean(false)
    val settle: (Map<String, Any?>) -> Unit = { p -> if (settled.compareAndSet(false, true)) callback(p) }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      settle(mapOf("ok" to false, "reason" to "api_below_24"))
      return
    }
    val safeDur = durationMs.coerceIn(120L, 2500L)
    val path = Path().apply { moveTo(x1, y1); lineTo(x2, y2) }
    val stroke = GestureDescription.StrokeDescription(path, 0L, safeDur)
    service.markAutomatedGestureStart()
    val accepted = service.dispatchGesture(
      GestureDescription.Builder().addStroke(stroke).build(),
      object : AccessibilityService.GestureResultCallback() {
        override fun onCompleted(gestureDescription: GestureDescription?) {
          service.markAutomatedGestureEnd()
          settle(mapOf("ok" to true, "completed" to true, "durationMs" to safeDur))
        }
        override fun onCancelled(gestureDescription: GestureDescription?) {
          service.markAutomatedGestureEnd()
          settle(mapOf("ok" to false, "completed" to false, "cancelled" to true, "reason" to "drag_cancelled"))
        }
      },
      null
    )
    if (!accepted) {
      service.markAutomatedGestureEnd()
      settle(mapOf("ok" to false, "completed" to false, "reason" to "dispatch_rejected"))
    }
  }

  fun batchTapSequence(
    service: FlowAccessibilityService,
    pointsJson: String,
    delayMs: Long = 220L,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val settled = AtomicBoolean(false)
    val settle: (Map<String, Any?>) -> Unit = { p -> if (settled.compareAndSet(false, true)) callback(p) }
    val pts = mutableListOf<Pair<Float, Float>>()
    try {
      val arr = JSONArray(pointsJson)
      val cap = minOf(arr.length(), 30)
      for (i in 0 until cap) {
        val obj = arr.optJSONObject(i)
        if (obj != null && obj.has("x") && obj.has("y")) {
          pts.add(obj.getDouble("x").toFloat() to obj.getDouble("y").toFloat())
        } else {
          val pair = arr.optJSONArray(i)
          if (pair != null && pair.length() >= 2) {
            pts.add(pair.getDouble(0).toFloat() to pair.getDouble(1).toFloat())
          }
        }
      }
    } catch (_: Throwable) {
      settle(mapOf("ok" to false, "completedCount" to 0, "reason" to "invalid_points_json"))
      return
    }
    if (pts.isEmpty()) {
      settle(mapOf("ok" to false, "completedCount" to 0, "reason" to "empty_points"))
      return
    }

    val safeDelay = delayMs.coerceIn(80L, 1200L)
    val handler = Handler(Looper.getMainLooper())
    val startedAt = System.currentTimeMillis()
    var idx = 0
    var okCount = 0

    fun stepNext() {
      if (FlowAccessibilityWatcher.lastUserTouchOverrideAtMs > startedAt ||
        FlowAccessibilityWatcher.lastPanicStopAtMs > startedAt
      ) {
        settle(mapOf("ok" to false, "completedCount" to okCount, "total" to pts.size, "cancelled" to true, "reason" to "user_override"))
        return
      }
      if (idx >= pts.size) {
        settle(mapOf("ok" to (okCount > 0), "completedCount" to okCount, "total" to pts.size, "cancelled" to false))
        return
      }
      val (px, py) = pts[idx]
      idx += 1
      FlowAccessibilityHelpers.dispatchTapWithResult(service, px, py, 95L) { res ->
        if (res["ok"] == true) okCount += 1
        if (idx >= pts.size) {
          settle(mapOf("ok" to (okCount > 0), "completedCount" to okCount, "total" to pts.size, "cancelled" to false))
        } else {
          handler.postDelayed({ stepNext() }, safeDelay)
        }
      }
    }
    stepNext()
  }

  private fun getRootsForSearch(service: FlowAccessibilityService): List<AccessibilityNodeInfo> {
    val roots = mutableListOf<AccessibilityNodeInfo>()
    val winList = try { service.windows?.sortedByDescending { it.layer } } catch (_: Throwable) { null }
    for (win in winList.orEmpty()) {
      if (win == null || win.type == AccessibilityWindowInfo.TYPE_SYSTEM ||
        win.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY
      ) continue
      val r = try { win.root } catch (_: Throwable) { null } ?: continue
      val pkg = r.packageName?.toString().orEmpty()
      if (pkg == service.packageName || pkg == "com.android.systemui") {
        FlowAccessibilityHelpers.safeRecycle(r)
        continue
      }
      roots.add(r)
    }
    if (roots.isEmpty()) {
      val r = try { service.rootInActiveWindow } catch (_: Throwable) { null }
      if (r != null && r.packageName?.toString() != service.packageName) roots.add(r)
    }
    return roots
  }

  fun clickNodeById(service: FlowAccessibilityService, nodeIdOrViewId: String): Boolean {
    val query = nodeIdOrViewId.trim()
    if (query.isEmpty()) return false
    val numericTarget = query.toIntOrNull()
    val roots = getRootsForSearch(service)
    var count = 0
    fun findMatch(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
      if (node == null) return null
      val isVisible = node.isVisibleToUser
      val rawText = node.text?.toString()?.trim().orEmpty()
      val desc = node.contentDescription?.toString()?.trim().orEmpty()
      val viewId = node.viewIdResourceName.orEmpty()
      if (isVisible && (rawText.isNotEmpty() || desc.isNotEmpty() || node.isEditable || node.isClickable || node.isCheckable || node.isScrollable || node.isPassword)) {
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (rect.right > rect.left && rect.bottom > rect.top) {
          count += 1
          if (numericTarget != null && count == numericTarget) return node
          if (numericTarget == null && (viewId.equals(query, true) || viewId.endsWith(":id/$query", true))) return node
        }
      }
      for (i in 0 until node.childCount) {
        val child = node.getChild(i) ?: continue
        val found = findMatch(child)
        if (found != null) { if (found !== child) FlowAccessibilityHelpers.safeRecycle(child); return found }
        FlowAccessibilityHelpers.safeRecycle(child)
      }
      return null
    }

    service.markAutomatedGestureStart()
    return try {
      for (r in roots) {
        val m = findMatch(r)
        if (m != null) {
          val ok = FlowAccessibilityHelpers.clickNodeOrParent(m)
          if (m !== r) FlowAccessibilityHelpers.safeRecycle(m)
          if (ok) return true
        }
      }
      false
    } finally {
      service.markAutomatedGestureEnd()
      roots.forEach { FlowAccessibilityHelpers.safeRecycle(it) }
    }
  }

  fun clickNearestClickable(
    service: FlowAccessibilityService,
    x: Float,
    y: Float,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val ix = x.toInt()
    val iy = y.toInt()
    val roots = getRootsForSearch(service)
    var bestNode: AccessibilityNodeInfo? = null
    var bestArea = Long.MAX_VALUE

    fun scan(node: AccessibilityNodeInfo?) {
      if (node == null) return
      if (node.isVisibleToUser && (node.isClickable || node.isCheckable)) {
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (rect.right > rect.left && rect.bottom > rect.top &&
          ix in (rect.left - 24)..(rect.right + 24) && iy in (rect.top - 24)..(rect.bottom + 24)
        ) {
          val area = (rect.right - rect.left).toLong() * (rect.bottom - rect.top).toLong()
          if (area < bestArea) {
            if (bestNode != null && bestNode !== node) FlowAccessibilityHelpers.safeRecycle(bestNode)
            bestArea = area
            bestNode = node
            return
          }
        }
      }
      for (i in 0 until node.childCount) {
        val child = node.getChild(i) ?: continue
        scan(child)
        if (child !== bestNode) FlowAccessibilityHelpers.safeRecycle(child)
      }
    }

    try {
      for (r in roots) scan(r)
      val matched = bestNode
      if (matched != null) {
        service.markAutomatedGestureStart()
        val ok = try { FlowAccessibilityHelpers.clickNodeOrParent(matched) } finally { service.markAutomatedGestureEnd() }
        if (ok) {
          callback(mapOf("ok" to true, "method" to "action_click", "x" to ix, "y" to iy))
          return
        }
      }
    } finally {
      roots.forEach { if (it !== bestNode) FlowAccessibilityHelpers.safeRecycle(it) }
      if (bestNode != null) FlowAccessibilityHelpers.safeRecycle(bestNode)
    }
    FlowAccessibilityHelpers.dispatchTapWithResult(service, x, y, 100L) { res ->
      callback(res + mapOf("method" to "tap_fallback", "x" to ix, "y" to iy))
    }
  }
}