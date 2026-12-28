package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.util.Base64
import android.view.Display
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

/**
 * Pure helper utilities extracted from FlowAccessibilityService.kt so every file stays < 500L.
 * Handles safe node recycling, isPassword-aware UI tree collection, GestureResultCallback taps,
 * DisplayCutout/insets inspection, and atomic frame+tree snapshots.
 */
object FlowAccessibilityHelpers {
  fun safeRecycle(node: AccessibilityNodeInfo?) {
    if (node == null) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      @Suppress("DEPRECATION")
      try { node.recycle() } catch (_: Throwable) {}
    }
  }

  fun collectNodes(node: AccessibilityNodeInfo?, out: JSONArray, maxNodes: Int, windowLayer: Int = 0) {
    if (node == null || out.length() >= maxNodes) return

    val visible = node.isVisibleToUser
    val isPassword = node.isPassword
    val rawText = node.text?.toString()?.trim().orEmpty()
    // Never expose raw password characters into JS / LLM payloads
    val text = if (isPassword && rawText.isNotEmpty()) "[PASSWORD]" else rawText
    val desc = node.contentDescription?.toString()?.trim().orEmpty()
    val hintText = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) node.hintText?.toString()?.trim().orEmpty() else ""
    val editable = node.isEditable
    val clickable = node.isClickable
    val checkable = node.isCheckable
    val scrollable = node.isScrollable

    if (visible && (text.isNotEmpty() || desc.isNotEmpty() || hintText.isNotEmpty() || editable || clickable || checkable || scrollable || isPassword)) {
      val rect = Rect()
      node.getBoundsInScreen(rect)
      val width = rect.right - rect.left
      val height = rect.bottom - rect.top
      if (width > 0 && height > 0) {
        val nextId = out.length() + 1
        val obj = JSONObject()
          .put("nodeId", nextId)
          .put("text", text)
          .put("contentDesc", desc)
          .put("contentDescription", desc)
          .put("hintText", hintText)
          .put("viewIdResourceName", node.viewIdResourceName.orEmpty())
          .put("packageName", node.packageName?.toString().orEmpty())
          .put("className", node.className?.toString().orEmpty())
          .put("isVisibleToUser", visible)
          .put("isEditable", editable)
          .put("isPassword", isPassword)
          .put("isClickable", clickable)
          .put("isCheckable", checkable)
          .put("isChecked", node.isChecked)
          .put("isSelected", node.isSelected)
          .put("isScrollable", scrollable)
          .put("isEnabled", node.isEnabled)
          .put("windowLayer", windowLayer)
          .put("cx", (rect.left + rect.right) / 2)
          .put("cy", (rect.top + rect.bottom) / 2)
          .put("bounds", JSONObject().put("left", rect.left).put("top", rect.top).put("right", rect.right).put("bottom", rect.bottom))
        out.put(obj)
      }
    }

    for (i in 0 until node.childCount) {
      if (out.length() >= maxNodes) break
      val child = node.getChild(i) ?: continue
      try {
        collectNodes(child, out, maxNodes, windowLayer)
      } finally {
        safeRecycle(child)
      }
    }
  }

  /** Collects visible UI nodes across top active non-FlowOS windows (fixes empty tree on Play Store bottom sheets & dialogs). */
  fun collectAllWindowsTree(service: FlowAccessibilityService, maxNodes: Int): JSONArray {
    val arr = JSONArray()
    val selfPkg = service.packageName
    val visitedWindowIds = HashSet<Int>()

    val winList = try { service.windows?.sortedByDescending { it.layer } } catch (_: Throwable) { null }
    for (win in winList.orEmpty()) {
      if (win == null || arr.length() >= maxNodes) continue
      if (win.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY || win.type == AccessibilityWindowInfo.TYPE_SYSTEM) continue
      val winRoot = try { win.root } catch (_: Throwable) { null } ?: continue
      val pkg = winRoot.packageName?.toString().orEmpty()
      if (pkg == selfPkg || pkg == "com.android.systemui") {
        safeRecycle(winRoot)
        continue
      }
      visitedWindowIds.add(win.id)
      try { collectNodes(winRoot, arr, maxNodes, win.layer) } finally { safeRecycle(winRoot) }
    }

    // Fallback/supplement with rootInActiveWindow if windows were empty or missed active dialog
    val activeRoot = try { service.rootInActiveWindow } catch (_: Throwable) { null }
    if (activeRoot != null) {
      val pkg = activeRoot.packageName?.toString().orEmpty()
      val activeWinId = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) activeRoot.windowId else -1
      try {
        if (pkg != selfPkg && (arr.length() == 0 || (activeWinId != -1 && !visitedWindowIds.contains(activeWinId)))) {
          collectNodes(activeRoot, arr, maxNodes, 999)
        }
      } finally {
        safeRecycle(activeRoot)
      }
    }
    return arr
  }

  fun clickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
    var current: AccessibilityNodeInfo? = node
    var depth = 0
    val toRecycle = mutableListOf<AccessibilityNodeInfo>()
    try {
      while (current != null && depth < 5) {
        if (current.isClickable && current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
          return true
        }
        val parent = current.parent
        if (parent != null) toRecycle.add(parent)
        current = parent
        depth += 1
      }
      return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    } finally {
      toRecycle.forEach { safeRecycle(it) }
    }
  }

  fun longClickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
    var current: AccessibilityNodeInfo? = node
    var depth = 0
    val toRecycle = mutableListOf<AccessibilityNodeInfo>()
    try {
      while (current != null && depth < 5) {
        if (current.isLongClickable && current.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)) {
          return true
        }
        val parent = current.parent
        if (parent != null) toRecycle.add(parent)
        current = parent
        depth += 1
      }
      return node.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)
    } finally {
      toRecycle.forEach { safeRecycle(it) }
    }
  }

  fun findScrollableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
    if (node == null) return null
    if (node.isScrollable) return node
    for (i in 0 until node.childCount) {
      val found = findScrollableNode(node.getChild(i))
      if (found != null) return found
    }
    return null
  }

  fun dispatchTapWithResult(
    service: FlowAccessibilityService,
    x: Float,
    y: Float,
    durationMs: Long,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val settled = AtomicBoolean(false)
    val settle: (Map<String, Any?>) -> Unit = { payload ->
      if (settled.compareAndSet(false, true)) callback(payload)
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      settle(mapOf("ok" to false, "completed" to false, "cancelled" to false, "reason" to "api_below_24"))
      return
    }
    val safeDur = durationMs.coerceIn(40L, 400L)
    val path = Path().apply { moveTo(x, y) }
    val stroke = GestureDescription.StrokeDescription(path, 0L, safeDur)
    service.markAutomatedGestureStart()
    val accepted = service.dispatchGesture(
      GestureDescription.Builder().addStroke(stroke).build(),
      object : AccessibilityService.GestureResultCallback() {
        override fun onCompleted(gestureDescription: GestureDescription?) {
          service.markAutomatedGestureEnd()
          settle(mapOf("ok" to true, "completed" to true, "cancelled" to false, "durationMs" to safeDur))
        }

        override fun onCancelled(gestureDescription: GestureDescription?) {
          service.markAutomatedGestureEnd()
          settle(mapOf("ok" to false, "completed" to false, "cancelled" to true, "durationMs" to safeDur, "reason" to "gesture_cancelled"))
        }
      },
      null
    )
    if (!accepted) {
      service.markAutomatedGestureEnd()
      settle(mapOf("ok" to false, "completed" to false, "cancelled" to false, "durationMs" to safeDur, "reason" to "dispatch_rejected"))
    }
  }

  fun getDisplayMetricsAndCutout(context: Context): Map<String, Any?> {
    return try {
      val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
        val metrics = wm.maximumWindowMetrics
        val bounds = metrics.bounds
        val wi = metrics.windowInsets
        val bars = wi.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars())
        val cutout = wi.displayCutout
        val cTop = cutout?.safeInsetTop ?: 0
        val cLeft = cutout?.safeInsetLeft ?: 0
        val cRight = cutout?.safeInsetRight ?: 0
        val cBottom = cutout?.safeInsetBottom ?: 0
        mapOf(
          "width" to bounds.width(),
          "height" to bounds.height(),
          "screenWidth" to bounds.width(),
          "screenHeight" to bounds.height(),
          "statusBarTop" to bars.top,
          "navBarBottom" to bars.bottom,
          "cutoutTop" to cTop,
          "cutoutLeft" to cLeft,
          "cutoutRight" to cRight,
          "cutoutBottom" to cBottom,
          "hasCutout" to (cutout != null),
          "insets" to mapOf("top" to maxOf(bars.top, cTop), "bottom" to maxOf(bars.bottom, cBottom), "left" to maxOf(bars.left, cLeft), "right" to maxOf(bars.right, cRight))
        )
      } else {
        val dm = context.resources.displayMetrics
        mapOf(
          "width" to dm.widthPixels, "height" to dm.heightPixels,
          "screenWidth" to dm.widthPixels, "screenHeight" to dm.heightPixels,
          "statusBarTop" to 0, "navBarBottom" to 0,
          "cutoutTop" to 0, "cutoutLeft" to 0, "cutoutRight" to 0, "cutoutBottom" to 0,
          "hasCutout" to false, "insets" to mapOf("top" to 0, "bottom" to 0, "left" to 0, "right" to 0)
        )
      }
    } catch (_: Throwable) {
      val dm = context.resources.displayMetrics
      mapOf(
        "width" to dm.widthPixels, "height" to dm.heightPixels,
        "screenWidth" to dm.widthPixels, "screenHeight" to dm.heightPixels,
        "statusBarTop" to 0, "navBarBottom" to 0,
        "cutoutTop" to 0, "cutoutLeft" to 0, "cutoutRight" to 0, "cutoutBottom" to 0,
        "hasCutout" to false, "insets" to mapOf("top" to 0, "bottom" to 0, "left" to 0, "right" to 0)
      )
    }
  }

  private fun jsonArrayToMaps(arr: JSONArray): List<Map<String, Any?>> {
    val list = ArrayList<Map<String, Any?>>(arr.length())
    for (i in 0 until arr.length()) {
      val o = arr.optJSONObject(i) ?: continue
      val b = o.optJSONObject("bounds")
      list.add(mapOf(
        "nodeId" to o.optInt("nodeId"), "text" to o.optString("text"),
        "contentDesc" to o.optString("contentDesc"), "contentDescription" to o.optString("contentDescription"),
        "hintText" to o.optString("hintText"), "viewIdResourceName" to o.optString("viewIdResourceName"),
        "packageName" to o.optString("packageName"), "className" to o.optString("className"),
        "isVisibleToUser" to o.optBoolean("isVisibleToUser"), "isEditable" to o.optBoolean("isEditable"),
        "isPassword" to o.optBoolean("isPassword"), "isClickable" to o.optBoolean("isClickable"),
        "isCheckable" to o.optBoolean("isCheckable"), "isChecked" to o.optBoolean("isChecked"),
        "isSelected" to o.optBoolean("isSelected"), "isScrollable" to o.optBoolean("isScrollable"),
        "windowLayer" to o.optInt("windowLayer"), "cx" to o.optInt("cx"), "cy" to o.optInt("cy"),
        "bounds" to if (b != null) mapOf("left" to b.optInt("left"), "top" to b.optInt("top"), "right" to b.optInt("right"), "bottom" to b.optInt("bottom")) else null
      ))
    }
    return list
  }

  fun captureFrameAndTree(
    service: FlowAccessibilityService,
    maxNodes: Int,
    quality: Int,
    maxWidth: Int,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val settled = AtomicBoolean(false)
    val settle: (Map<String, Any?>) -> Unit = { payload ->
      if (settled.compareAndSet(false, true)) callback(payload)
    }
    val metrics = getDisplayMetricsAndCutout(service)
    val arr = collectAllWindowsTree(service, maxNodes.coerceIn(20, 200))
    val treeJson = arr.toString()
    val nodesList = jsonArrayToMaps(arr)
    val fgPkg = nodesList.firstOrNull { (it["packageName"] as? String)?.isNotEmpty() == true }?.get("packageName") as? String ?: ""
    val commonExtra = mapOf(
      "tree" to treeJson,
      "nodes" to nodesList,
      "foregroundPackage" to fgPkg,
      "frameTimestampMs" to System.currentTimeMillis()
    )

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      settle(metrics + commonExtra + mapOf("ok" to true, "base64" to "", "imgWidth" to 0, "imgHeight" to 0, "reason" to "api_below_30_tree_only"))
      return
    }

    val safeQuality = quality.coerceIn(20, 95)
    val safeMaxWidth = maxWidth.coerceIn(240, 1440)
    try {
      service.takeScreenshot(
        Display.DEFAULT_DISPLAY,
        ContextCompat.getMainExecutor(service),
        object : AccessibilityService.TakeScreenshotCallback {
          override fun onSuccess(screenshot: AccessibilityService.ScreenshotResult) {
            val hwBuffer = screenshot.hardwareBuffer
            var rawBitmap: Bitmap? = null
            var softBitmap: Bitmap? = null
            var scaledBitmap: Bitmap? = null
            try {
              rawBitmap = Bitmap.wrapHardwareBuffer(hwBuffer, screenshot.colorSpace)
              if (rawBitmap == null) {
                settle(metrics + commonExtra + mapOf("ok" to true, "base64" to "", "imgWidth" to 0, "imgHeight" to 0, "reason" to "bitmap_wrap_failed"))
                return
              }
              softBitmap = rawBitmap.copy(Bitmap.Config.ARGB_8888, false)
              val targetW = safeMaxWidth.coerceAtMost(softBitmap.width)
              scaledBitmap = if (softBitmap.width > targetW) {
                val targetH = ((softBitmap.height.toFloat() / softBitmap.width.toFloat()) * targetW)
                  .roundToInt().coerceAtLeast(1)
                Bitmap.createScaledBitmap(softBitmap, targetW, targetH, true)
              } else softBitmap
              val out = ByteArrayOutputStream()
              scaledBitmap.compress(Bitmap.CompressFormat.JPEG, safeQuality, out)
              val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
              settle(
                metrics + commonExtra + mapOf(
                  "ok" to true,
                  "base64" to b64,
                  "frameWidth" to scaledBitmap.width,
                  "frameHeight" to scaledBitmap.height,
                  "imgWidth" to scaledBitmap.width,
                  "imgHeight" to scaledBitmap.height
                )
              )
            } catch (err: Throwable) {
              settle(metrics + commonExtra + mapOf("ok" to true, "base64" to "", "imgWidth" to 0, "imgHeight" to 0, "reason" to (err.message ?: "encode_error")))
            } finally {
              if (scaledBitmap != null && scaledBitmap !== softBitmap) scaledBitmap.recycle()
              if (softBitmap != null && softBitmap !== rawBitmap) softBitmap.recycle()
              rawBitmap?.recycle()
              try { hwBuffer.close() } catch (_: Throwable) {}
            }
          }

          override fun onFailure(errorCode: Int) {
            settle(metrics + commonExtra + mapOf("ok" to true, "base64" to "", "imgWidth" to 0, "imgHeight" to 0, "reason" to "screenshot_error_$errorCode"))
          }
        }
      )
    } catch (err: Throwable) {
      settle(metrics + commonExtra + mapOf("ok" to true, "base64" to "", "imgWidth" to 0, "imgHeight" to 0, "reason" to (err.message ?: "take_screenshot_failed")))
    }
  }
}
