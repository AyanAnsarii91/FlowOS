package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.ayan.flowos.flownative.overlay.FlowAnnotationOverlay
import org.json.JSONArray
import org.json.JSONObject

/**
 * Modular helper keeping FlowAccessibilityService.kt strictly < 500 lines:
 * - Double-tap Volume Down panic stop (500ms) -> clears annotations + emits onPanicStop
 * - Debounced (400ms) onWindowChanged event for proactive screen cues
 * - pinch gesture, clipboard-fallback typing, and structured findNodes query
 */
object FlowAccessibilityWatcher {
  private const val PANIC_WINDOW_MS = 500L
  private const val WINDOW_DEBOUNCE_MS = 400L

  private val handler = Handler(Looper.getMainLooper())
  private var lastVolDownMs = 0L
  private var lastTouchOverrideEmitMs = 0L
  private var pendingWindowRunnable: Runnable? = null
  private var lastEmittedSig = ""

  @Volatile var onPanicStop: ((Long) -> Unit)? = null
  @Volatile var onWindowChanged: ((Map<String, Any?>) -> Unit)? = null
  @Volatile var onUserTouchOverride: ((Map<String, Any?>) -> Unit)? = null
  @Volatile var lastUserTouchOverrideAtMs: Long = 0L
  @Volatile var lastPanicStopAtMs: Long = 0L

  fun handleKeyEvent(event: KeyEvent?): Boolean {
    if (event == null || event.keyCode != KeyEvent.KEYCODE_VOLUME_DOWN || event.action != KeyEvent.ACTION_DOWN) {
      return false
    }
    if (event.repeatCount > 0) return false
    val now = System.currentTimeMillis()
    if (now - lastVolDownMs <= PANIC_WINDOW_MS) {
      lastVolDownMs = 0L
      lastPanicStopAtMs = now
      FlowAnnotationOverlay.clearAnnotations()
      try { onPanicStop?.invoke(now) } catch (_: Throwable) {}
      return true
    }
    lastVolDownMs = now
    return false
  }

  fun handleWindowEvent(service: FlowAccessibilityService, event: AccessibilityEvent?) {
    if (event == null) return
    val type = event.eventType
    if (type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && type != AccessibilityEvent.TYPE_WINDOWS_CHANGED) return
    val pkg = event.packageName?.toString()?.trim().orEmpty()
    if (pkg.isEmpty() || pkg == service.packageName || pkg == "com.android.systemui") return
    val cls = event.className?.toString()?.trim().orEmpty()
    val title = event.text?.firstOrNull()?.toString()?.trim().orEmpty()

    pendingWindowRunnable?.let { handler.removeCallbacks(it) }
    val r = Runnable {
      pendingWindowRunnable = null
      val sig = computeTreeSignature(service, pkg, cls)
      if (sig == lastEmittedSig) return@Runnable
      lastEmittedSig = sig
      try {
        onWindowChanged?.invoke(
          mapOf("packageName" to pkg, "className" to cls, "title" to title, "treeSignature" to sig, "timestamp" to System.currentTimeMillis())
        )
      } catch (_: Throwable) {}
    }
    pendingWindowRunnable = r
    handler.postDelayed(r, WINDOW_DEBOUNCE_MS)
  }

  private fun computeTreeSignature(service: FlowAccessibilityService, pkg: String, cls: String): String {
    val root = try { service.rootInActiveWindow } catch (_: Throwable) { null } ?: return "$pkg|$cls|0"
    val sb = StringBuilder("$pkg|$cls|${root.childCount}")
    for (i in 0 until minOf(root.childCount, 8)) {
      val c = root.getChild(i) ?: continue
      val t = c.text?.toString()?.take(12).orEmpty()
      if (t.isNotEmpty()) sb.append(':').append(t)
    }
    return sb.toString().hashCode().toString(16)
  }

  fun performPinch(service: FlowAccessibilityService, cx: Float, cy: Float, startDist: Float, endDist: Float, durationMs: Long): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    val safeDur = durationMs.coerceIn(120L, 1500L)
    val p1 = Path().apply { moveTo(cx - startDist / 2f, cy); lineTo(cx - endDist / 2f, cy) }
    val p2 = Path().apply { moveTo(cx + startDist / 2f, cy); lineTo(cx + endDist / 2f, cy) }
    val desc = GestureDescription.Builder()
      .addStroke(GestureDescription.StrokeDescription(p1, 0L, safeDur))
      .addStroke(GestureDescription.StrokeDescription(p2, 0L, safeDur))
      .build()
    return service.dispatchGesture(desc, null, null)
  }

  fun typeWithClipboardFallback(service: FlowAccessibilityService, text: String): Boolean {
    if (service.typeTextIntoFocusedOrEditable(text)) return true
    return try {
      val cm = service.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      cm.setPrimaryClip(ClipData.newPlainText("flowos_input", text))
      val root = service.rootInActiveWindow ?: return false
      val target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return false
      target.performAction(AccessibilityNodeInfo.ACTION_PASTE)
    } catch (_: Throwable) {
      false
    }
  }

  fun findNodesJson(service: FlowAccessibilityService, query: String, maxResults: Int = 25): String {
    val q = query.trim().lowercase()
    val arr = JSONArray()
    val limit = maxResults.coerceIn(1, 80)

    fun walk(node: AccessibilityNodeInfo?) {
      if (node == null || arr.length() >= limit) return
      val t = node.text?.toString()?.trim().orEmpty()
      val d = node.contentDescription?.toString()?.trim().orEmpty()
      val id = node.viewIdResourceName.orEmpty()
      if (q.isEmpty() || t.lowercase().contains(q) || d.lowercase().contains(q) || id.lowercase().contains(q)) {
        if (t.isNotEmpty() || d.isNotEmpty() || id.isNotEmpty() || node.isEditable) {
          val rect = Rect()
          node.getBoundsInScreen(rect)
          arr.put(
            JSONObject()
              .put("text", t).put("contentDescription", d).put("viewId", id)
              .put("className", node.className?.toString().orEmpty())
              .put("clickable", node.isClickable).put("editable", node.isEditable)
              .put("bounds", JSONObject().put("left", rect.left).put("top", rect.top).put("right", rect.right).put("bottom", rect.bottom))
          )
        }
      }
      for (i in 0 until node.childCount) {
        if (arr.length() >= limit) break
        walk(node.getChild(i))
      }
    }

    val activeRoot = try { service.rootInActiveWindow } catch (_: Throwable) { null }
    if (activeRoot != null) walk(activeRoot)
    if (arr.length() == 0) {
      val winList = try { service.windows?.sortedByDescending { it.layer } } catch (_: Throwable) { null }
      for (win in winList.orEmpty()) {
        if (win == null || win.type == AccessibilityWindowInfo.TYPE_SYSTEM) continue
        val winRoot = try { win.root } catch (_: Throwable) { null } ?: continue
        if (winRoot.packageName?.toString() == "com.android.systemui") continue
        walk(winRoot)
        if (arr.length() >= limit) break
      }
    }
    return arr.toString()
  }

  fun performImeAction(service: FlowAccessibilityService): Boolean {
    val root = try { service.rootInActiveWindow } catch (_: Throwable) { null } ?: return false
    val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && focused != null) {
      if (focused.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
        return true
      }
    }
    return service.clickNodeByLabels(listOf("search", "enter", "go", "done", "send"), skipEditable = true)
  }

  fun triggerPanicStopNow(): Long {
    val now = System.currentTimeMillis()
    lastPanicStopAtMs = now
    FlowAnnotationOverlay.clearAnnotations()
    try { onPanicStop?.invoke(now) } catch (_: Throwable) {}
    return now
  }

  /** Emits a non-blocking manual touch override signal when the user physically interacts mid-loop. */
  fun handleTouchOverride(service: FlowAccessibilityService, event: AccessibilityEvent?) {
    if (event == null || service.isAutomationGestureActive) return
    val type = event.eventType
    if (type != AccessibilityEvent.TYPE_VIEW_CLICKED &&
      type != AccessibilityEvent.TYPE_VIEW_SCROLLED &&
      type != AccessibilityEvent.TYPE_TOUCH_INTERACTION_START
    ) return
    val now = System.currentTimeMillis()
    if (now - service.lastAutomatedGestureAtMs < 450L) return
    if (now - lastTouchOverrideEmitMs < 250L) return
    val pkg = event.packageName?.toString()?.trim().orEmpty()
    if (pkg == service.packageName || pkg == "com.android.systemui") return
    lastTouchOverrideEmitMs = now
    lastUserTouchOverrideAtMs = now
    try {
      onUserTouchOverride?.invoke(mapOf("packageName" to pkg, "eventType" to type, "timestamp" to now))
    } catch (_: Throwable) {}
  }

  fun cleanup() {
    pendingWindowRunnable?.let { handler.removeCallbacks(it) }
    pendingWindowRunnable = null
    onPanicStop = null
    onWindowChanged = null
    onUserTouchOverride = null
  }
}
