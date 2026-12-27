package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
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
import org.json.JSONArray

class FlowAccessibilityService : AccessibilityService() {
  @Volatile var isAutomationGestureActive: Boolean = false
  @Volatile var lastAutomatedGestureAtMs: Long = 0L

  fun markAutomatedGestureStart() {
    isAutomationGestureActive = true
    lastAutomatedGestureAtMs = System.currentTimeMillis()
  }

  fun markAutomatedGestureEnd() {
    lastAutomatedGestureAtMs = System.currentTimeMillis()
    isAutomationGestureActive = false
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    FlowAccessibilityWatcher.handleWindowEvent(this, event)
    FlowAccessibilityWatcher.handleTouchOverride(this, event)
  }

  override fun onKeyEvent(event: KeyEvent?): Boolean =
    if (FlowAccessibilityWatcher.handleKeyEvent(event)) true else super.onKeyEvent(event)

  override fun onInterrupt() {}

  override fun onUnbind(intent: Intent?): Boolean {
    if (instance === this) instance = null
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    super.onDestroy()
  }

  fun getScreenTreeJson(maxNodes: Int = 120): String {
    val arr = JSONArray()
    try {
      val root = try { rootInActiveWindow } catch (_: Throwable) { null }
      if (root != null) {
        try { FlowAccessibilityHelpers.collectNodes(root, arr, maxNodes) } finally { FlowAccessibilityHelpers.safeRecycle(root) }
      }
      if (arr.length() == 0) {
        val winList = try { windows?.sortedByDescending { it.layer } } catch (_: Throwable) { null }
        for (win in winList.orEmpty()) {
          if (win == null || win.type == AccessibilityWindowInfo.TYPE_SYSTEM) continue
          val winRoot = try { win.root } catch (_: Throwable) { null } ?: continue
          val pkg = winRoot.packageName?.toString().orEmpty()
          if (pkg == "com.android.systemui") { FlowAccessibilityHelpers.safeRecycle(winRoot); continue }
          try { FlowAccessibilityHelpers.collectNodes(winRoot, arr, maxNodes) } finally { FlowAccessibilityHelpers.safeRecycle(winRoot) }
          if (arr.length() > 0) break
        }
      }
      return arr.toString()
    } catch (_: Throwable) {
      return "[]"
    }
  }

  fun tapAt(x: Float, y: Float, durationMs: Long = 100L): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    val safeDur = durationMs.coerceIn(40L, 400L)
    val path = Path().apply { moveTo(x, y) }
    val stroke = GestureDescription.StrokeDescription(path, 0L, safeDur)
    markAutomatedGestureStart()
    val accepted = dispatchGesture(
      GestureDescription.Builder().addStroke(stroke).build(),
      object : GestureResultCallback() {
        override fun onCompleted(gestureDescription: GestureDescription?) { markAutomatedGestureEnd() }
        override fun onCancelled(gestureDescription: GestureDescription?) { markAutomatedGestureEnd() }
      },
      null
    )
    if (!accepted) markAutomatedGestureEnd()
    return accepted
  }

  fun tapAtWithResult(x: Float, y: Float, durationMs: Long = 100L, callback: (Map<String, Any?>) -> Unit) {
    FlowAccessibilityHelpers.dispatchTapWithResult(this, x, y, durationMs, callback)
  }

  fun performSwipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long = 280L): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    val safeDuration = durationMs.coerceIn(50L, 2000L)
    val path = Path().apply {
      moveTo(x1, y1)
      lineTo(x2, y2)
    }
    val stroke = GestureDescription.StrokeDescription(path, 0L, safeDuration)
    markAutomatedGestureStart()
    val accepted = dispatchGesture(
      GestureDescription.Builder().addStroke(stroke).build(),
      object : GestureResultCallback() {
        override fun onCompleted(gestureDescription: GestureDescription?) { markAutomatedGestureEnd() }
        override fun onCancelled(gestureDescription: GestureDescription?) { markAutomatedGestureEnd() }
      },
      null
    )
    if (!accepted) markAutomatedGestureEnd()
    return accepted
  }

  fun performScroll(direction: String): Boolean {
    val dir = direction.trim().lowercase()
    val root = rootInActiveWindow
    if (root != null && (dir == "down" || dir == "up")) {
      val scrollNode = FlowAccessibilityHelpers.findScrollableNode(root)
      if (scrollNode != null) {
        val action = if (dir == "down") AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        markAutomatedGestureStart()
        val ok = scrollNode.performAction(action)
        markAutomatedGestureEnd()
        if (ok) return true
      }
    }

    val m = resources.displayMetrics
    val w = m.widthPixels.toFloat()
    val h = m.heightPixels.toFloat()
    return when (dir) {
      "up" -> performSwipe(w * 0.5f, h * 0.25f, w * 0.5f, h * 0.78f, 280L)
      "left" -> performSwipe(w * 0.2f, h * 0.5f, w * 0.85f, h * 0.5f, 260L)
      "right" -> performSwipe(w * 0.85f, h * 0.5f, w * 0.2f, h * 0.5f, 260L)
      else -> performSwipe(w * 0.5f, h * 0.78f, w * 0.5f, h * 0.22f, 280L)
    }
  }

  fun clickNodeByLabels(labels: List<String>, skipEditable: Boolean = false): Boolean {
    val root = rootInActiveWindow ?: return false
    val targets = labels.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    if (targets.isEmpty()) return false
    val matched = findMatchingNode(root, targets, skipEditable) ?: return false
    markAutomatedGestureStart()
    return try { FlowAccessibilityHelpers.clickNodeOrParent(matched) } finally { markAutomatedGestureEnd() }
  }

  private fun findMatchingNode(node: AccessibilityNodeInfo?, targets: List<String>, skipEditable: Boolean): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    val isEditNode = node.isEditable || cls.contains("edittext")
    if (!(skipEditable && isEditNode)) {
      val nodeText = node.text?.toString()?.trim()?.lowercase().orEmpty()
      val nodeDesc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
      if (targets.any { t -> nodeText == t || nodeDesc == t || nodeText.contains(t) || nodeDesc.contains(t) }) return node
    }
    for (i in 0 until node.childCount) {
      val found = findMatchingNode(node.getChild(i), targets, skipEditable)
      if (found != null) return found
    }
    return null
  }

  private fun findNodeByViewId(node: AccessibilityNodeInfo?, viewId: String): AccessibilityNodeInfo? {
    if (node == null) return null
    val id = node.viewIdResourceName.orEmpty()
    if (id.equals(viewId, ignoreCase = true) || id.endsWith(":id/$viewId", ignoreCase = true)) return node
    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      val found = findNodeByViewId(child, viewId)
      if (found != null) {
        if (found !== child) FlowAccessibilityHelpers.safeRecycle(child)
        return found
      }
      FlowAccessibilityHelpers.safeRecycle(child)
    }
    return null
  }

  fun clickByViewId(viewId: String): Boolean {
    val clean = viewId.trim()
    if (clean.isEmpty()) return false
    val root = rootInActiveWindow ?: return false
    val matched = findNodeByViewId(root, clean)
    markAutomatedGestureStart()
    return try {
      if (matched != null) FlowAccessibilityHelpers.clickNodeOrParent(matched) else false
    } finally {
      markAutomatedGestureEnd()
      if (matched !== root) FlowAccessibilityHelpers.safeRecycle(matched)
      FlowAccessibilityHelpers.safeRecycle(root)
    }
  }

  fun longClickNodeByLabelOrId(query: String, isViewId: Boolean = false): Boolean {
    val clean = query.trim()
    if (clean.isEmpty()) return false
    val root = rootInActiveWindow ?: return false
    val matched = if (isViewId) findNodeByViewId(root, clean) else findMatchingNode(root, listOf(clean.lowercase()), skipEditable = false)
    markAutomatedGestureStart()
    return try {
      if (matched != null) FlowAccessibilityHelpers.longClickNodeOrParent(matched) else false
    } finally {
      markAutomatedGestureEnd()
      if (matched !== root) FlowAccessibilityHelpers.safeRecycle(matched)
      FlowAccessibilityHelpers.safeRecycle(root)
    }
  }

  fun typeTextIntoFocusedOrEditable(text: String): Boolean = typeTextIntoTarget(text, null, false)

  fun typeTextIntoTarget(text: String, target: String? = null, byViewId: Boolean = false): Boolean {
    val root = rootInActiveWindow ?: return false
    val cleanTarget = target?.trim().orEmpty()
    val node = if (cleanTarget.isNotEmpty()) {
      if (byViewId) findNodeByViewId(root, cleanTarget) else findEditableByQuery(root, cleanTarget.lowercase())
    } else {
      root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: findFirstEditable(root)
    }
    markAutomatedGestureStart()
    return try {
      if (node == null) return false
      node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
      val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
      node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    } finally {
      markAutomatedGestureEnd()
      if (node !== root) FlowAccessibilityHelpers.safeRecycle(node)
      FlowAccessibilityHelpers.safeRecycle(root)
    }
  }

  private fun findEditableByQuery(node: AccessibilityNodeInfo?, query: String): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    if (node.isEditable || cls.contains("edittext")) {
      val text = node.text?.toString()?.lowercase().orEmpty()
      val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
      val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) node.hintText?.toString()?.lowercase().orEmpty() else ""
      if (text.contains(query) || desc.contains(query) || hint.contains(query)) return node
    }
    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      val found = findEditableByQuery(child, query)
      if (found != null) {
        if (found !== child) FlowAccessibilityHelpers.safeRecycle(child)
        return found
      }
      FlowAccessibilityHelpers.safeRecycle(child)
    }
    return null
  }

  private fun findFirstEditable(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    if (node.isEditable || cls.contains("edittext")) return node
    for (i in 0 until node.childCount) {
      val found = findFirstEditable(node.getChild(i))
      if (found != null) return found
    }
    return null
  }

  fun performNamedGlobalAction(actionName: String): Boolean {
    val code = when (actionName.trim().uppercase()) {
      "BACK" -> GLOBAL_ACTION_BACK
      "HOME" -> GLOBAL_ACTION_HOME
      "RECENTS" -> GLOBAL_ACTION_RECENTS
      "NOTIFICATIONS" -> GLOBAL_ACTION_NOTIFICATIONS
      "QUICK_SETTINGS" -> GLOBAL_ACTION_QUICK_SETTINGS
      "POWER_DIALOG" -> GLOBAL_ACTION_POWER_DIALOG
      "LOCK_SCREEN" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_LOCK_SCREEN else return false
      "SCREENSHOT", "TAKE_SCREENSHOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_TAKE_SCREENSHOT else return false
      else -> return false
    }
    return performGlobalAction(code)
  }

  fun launchAppByPackage(packageName: String): Boolean {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return false
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    startActivity(launchIntent)
    return true
  }

  fun performDelayedSmartTap(
    targetPackage: String,
    queryKeywords: List<String>,
    skipKeywords: List<String>,
    initialDelayMs: Long,
    maxAttempts: Int,
    intervalMs: Long,
    callback: (Map<String, Any?>) -> Unit
  ) {
    val handler = Handler(Looper.getMainLooper())
    val normQuery = queryKeywords.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    val normSkip = skipKeywords.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    val safeAttempts = maxAttempts.coerceIn(1, 20)
    var attempt = 0

    val pollRunnable = object : Runnable {
      override fun run() {
        attempt += 1
        val root = rootInActiveWindow
        val currentPkg = root?.packageName?.toString().orEmpty()
        if (root != null && currentPkg == targetPackage) {
          val match = findSmartNode(root, normQuery, normSkip)
          if (match != null) {
            val rect = Rect()
            match.getBoundsInScreen(rect)
            val cx = (rect.left + rect.right) / 2
            val cy = (rect.top + rect.bottom) / 2
            val label = (match.text?.toString() ?: match.contentDescription?.toString() ?: "").trim().take(60)
            markAutomatedGestureStart()
            val clicked = try {
              FlowAccessibilityHelpers.clickNodeOrParent(match) || tapAt(cx.toFloat(), cy.toFloat())
            } finally {
              markAutomatedGestureEnd()
            }
            if (clicked) {
              callback(mapOf("ok" to true, "label" to label, "x" to cx, "y" to cy, "attempt" to attempt))
              return
            }
          }
        }
        if (attempt < safeAttempts) handler.postDelayed(this, intervalMs.coerceAtLeast(200L))
        else callback(mapOf("ok" to false, "reason" to (if (currentPkg != targetPackage) "target_package_not_foreground:$currentPkg" else "no_matching_node"), "attempt" to attempt))
      }
    }
    handler.postDelayed(pollRunnable, initialDelayMs.coerceAtLeast(0L))
  }

  private fun findSmartNode(node: AccessibilityNodeInfo?, queryKeywords: List<String>, skipKeywords: List<String>): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    val rawText = node.text?.toString()?.trim().orEmpty()
    val rawDesc = node.contentDescription?.toString()?.trim().orEmpty()
    val combined = "$rawText $rawDesc".trim().lowercase()
    val isSkipped = skipKeywords.any { kw -> if (kw == "ad") Regex("\\bad\\b").containsMatchIn(combined) else combined.contains(kw) }
    if (!(node.isEditable || cls.contains("edittext")) && node.isClickable && !isSkipped && combined.isNotEmpty()) {
      val rect = Rect()
      node.getBoundsInScreen(rect)
      if (rect.top > 350 && (rect.bottom - rect.top) > 120 && (queryKeywords.any { combined.contains(it) } || rawText.length > 18 || rawDesc.length > 18)) {
        return node
      }
    }
    for (i in 0 until node.childCount) {
      val found = findSmartNode(node.getChild(i), queryKeywords, skipKeywords)
      if (found != null) return found
    }
    return null
  }

  companion object {
    @Volatile
    var instance: FlowAccessibilityService? = null
  }
}
