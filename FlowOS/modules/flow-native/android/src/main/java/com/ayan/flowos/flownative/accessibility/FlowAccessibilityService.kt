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
import org.json.JSONObject

class FlowAccessibilityService : AccessibilityService() {
  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    FlowAccessibilityWatcher.handleWindowEvent(this, event)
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

  private fun safeRecycle(node: AccessibilityNodeInfo?) {
    if (node == null) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      @Suppress("DEPRECATION")
      try { node.recycle() } catch (_: Throwable) {}
    }
  }

  fun getScreenTreeJson(maxNodes: Int = 120): String {
    val arr = JSONArray()
    try {
      val root = try { rootInActiveWindow } catch (_: Throwable) { null }
      if (root != null) {
        try { collectNodes(root, arr, maxNodes) } finally { safeRecycle(root) }
      }
      if (arr.length() == 0) {
        val winList = try { windows?.sortedByDescending { it.layer } } catch (_: Throwable) { null }
        for (win in winList.orEmpty()) {
          if (win == null || win.type == AccessibilityWindowInfo.TYPE_SYSTEM) continue
          val winRoot = try { win.root } catch (_: Throwable) { null } ?: continue
          val pkg = winRoot.packageName?.toString().orEmpty()
          if (pkg == "com.android.systemui") { safeRecycle(winRoot); continue }
          try { collectNodes(winRoot, arr, maxNodes) } finally { safeRecycle(winRoot) }
          if (arr.length() > 0) break
        }
      }
      return arr.toString()
    } catch (_: Throwable) {
      return "[]"
    }
  }

  private fun collectNodes(node: AccessibilityNodeInfo?, out: JSONArray, maxNodes: Int) {
    if (node == null || out.length() >= maxNodes) return

    val visible = node.isVisibleToUser
    val text = node.text?.toString()?.trim().orEmpty()
    val desc = node.contentDescription?.toString()?.trim().orEmpty()
    val editable = node.isEditable
    val clickable = node.isClickable
    val scrollable = node.isScrollable

    // Only emit visible, non-zero-area meaningful nodes so complex apps don't exhaust maxNodes
    if (visible && (text.isNotEmpty() || desc.isNotEmpty() || editable || clickable || scrollable)) {
      val rect = Rect()
      node.getBoundsInScreen(rect)
      val width = rect.right - rect.left
      val height = rect.bottom - rect.top
      if (width > 0 && height > 0) {
        val obj = JSONObject()
          .put("text", text)
          .put("contentDescription", desc)
          .put("viewIdResourceName", node.viewIdResourceName.orEmpty())
          .put("packageName", node.packageName?.toString().orEmpty())
          .put("className", node.className?.toString().orEmpty())
          .put("isVisibleToUser", visible)
          .put("isEditable", editable)
          .put("isClickable", clickable)
          .put("isScrollable", scrollable)
          .put("isEnabled", node.isEnabled)
          .put("isChecked", node.isChecked)
          .put("cx", (rect.left + rect.right) / 2)
          .put("cy", (rect.top + rect.bottom) / 2)
          .put(
            "bounds",
            JSONObject()
              .put("left", rect.left)
              .put("top", rect.top)
              .put("right", rect.right)
              .put("bottom", rect.bottom)
          )
        out.put(obj)
      }
    }

    for (i in 0 until node.childCount) {
      if (out.length() >= maxNodes) break
      val child = node.getChild(i) ?: continue
      try {
        collectNodes(child, out, maxNodes)
      } finally {
        safeRecycle(child)
      }
    }
  }

  fun tapAt(x: Float, y: Float): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    val path = Path().apply { moveTo(x, y) }
    val stroke = GestureDescription.StrokeDescription(path, 0L, 60L)
    return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
  }

  fun performSwipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long = 280L): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    val safeDuration = durationMs.coerceIn(50L, 2000L)
    val path = Path().apply {
      moveTo(x1, y1)
      lineTo(x2, y2)
    }
    val stroke = GestureDescription.StrokeDescription(path, 0L, safeDuration)
    return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
  }

  fun performScroll(direction: String): Boolean {
    val dir = direction.trim().lowercase()
    val root = rootInActiveWindow
    if (root != null && (dir == "down" || dir == "up")) {
      val scrollNode = findScrollableNode(root)
      if (scrollNode != null) {
        val action = if (dir == "down") AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        if (scrollNode.performAction(action)) return true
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

  private fun findScrollableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
    if (node == null) return null
    if (node.isScrollable) return node
    for (i in 0 until node.childCount) {
      val found = findScrollableNode(node.getChild(i))
      if (found != null) return found
    }
    return null
  }

  fun clickNodeByLabels(labels: List<String>, skipEditable: Boolean = false): Boolean {
    val root = rootInActiveWindow ?: return false
    val targets = labels.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    if (targets.isEmpty()) return false
    val matched = findMatchingNode(root, targets, skipEditable) ?: return false
    return clickNodeOrParent(matched)
  }

  private fun findMatchingNode(
    node: AccessibilityNodeInfo?,
    targets: List<String>,
    skipEditable: Boolean
  ): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    val isEditNode = node.isEditable || cls.contains("edittext")

    if (!(skipEditable && isEditNode)) {
      val nodeText = node.text?.toString()?.trim()?.lowercase().orEmpty()
      val nodeDesc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
      if (targets.any { t -> nodeText == t || nodeDesc == t || nodeText.contains(t) || nodeDesc.contains(t) }) {
        return node
      }
    }

    for (i in 0 until node.childCount) {
      val found = findMatchingNode(node.getChild(i), targets, skipEditable)
      if (found != null) return found
    }
    return null
  }

  private fun clickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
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

  private fun longClickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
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

  private fun findNodeByViewId(node: AccessibilityNodeInfo?, viewId: String): AccessibilityNodeInfo? {
    if (node == null) return null
    val id = node.viewIdResourceName.orEmpty()
    if (id.equals(viewId, ignoreCase = true) || id.endsWith(":id/$viewId", ignoreCase = true)) {
      return node
    }
    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      val found = findNodeByViewId(child, viewId)
      if (found != null) {
        if (found !== child) safeRecycle(child)
        return found
      }
      safeRecycle(child)
    }
    return null
  }

  fun clickByViewId(viewId: String): Boolean {
    val clean = viewId.trim()
    if (clean.isEmpty()) return false
    val root = rootInActiveWindow ?: return false
    val matched = findNodeByViewId(root, clean)
    return try {
      if (matched != null) clickNodeOrParent(matched) else false
    } finally {
      if (matched !== root) safeRecycle(matched)
      safeRecycle(root)
    }
  }

  fun longClickNodeByLabelOrId(query: String, isViewId: Boolean = false): Boolean {
    val clean = query.trim()
    if (clean.isEmpty()) return false
    val root = rootInActiveWindow ?: return false
    val matched = if (isViewId) {
      findNodeByViewId(root, clean)
    } else {
      findMatchingNode(root, listOf(clean.lowercase()), skipEditable = false)
    }
    return try {
      if (matched != null) longClickNodeOrParent(matched) else false
    } finally {
      if (matched !== root) safeRecycle(matched)
      safeRecycle(root)
    }
  }

  fun typeTextIntoFocusedOrEditable(text: String): Boolean {
    return typeTextIntoTarget(text, null, false)
  }

  fun typeTextIntoTarget(text: String, target: String? = null, byViewId: Boolean = false): Boolean {
    val root = rootInActiveWindow ?: return false
    val cleanTarget = target?.trim().orEmpty()
    val node = if (cleanTarget.isNotEmpty()) {
      if (byViewId) findNodeByViewId(root, cleanTarget)
      else findEditableByQuery(root, cleanTarget.lowercase())
    } else {
      root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: findFirstEditable(root)
    }
    return try {
      if (node == null) return false
      node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
      val args = Bundle().apply {
        putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
      }
      node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    } finally {
      if (node !== root) safeRecycle(node)
      safeRecycle(root)
    }
  }

  private fun findEditableByQuery(node: AccessibilityNodeInfo?, query: String): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    val isEditNode = node.isEditable || cls.contains("edittext")
    if (isEditNode) {
      val text = node.text?.toString()?.lowercase().orEmpty()
      val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
      val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        node.hintText?.toString()?.lowercase().orEmpty()
      } else {
        ""
      }
      if (text.contains(query) || desc.contains(query) || hint.contains(query)) {
        return node
      }
    }
    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      val found = findEditableByQuery(child, query)
      if (found != null) {
        if (found !== child) safeRecycle(child)
        return found
      }
      safeRecycle(child)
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
      "SCREENSHOT", "TAKE_SCREENSHOT" -> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
          AccessibilityService.GLOBAL_ACTION_TAKE_SCREENSHOT
        } else {
          return false
        }
      }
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

  /**
   * Native Handler-based delayed smart tapper (independent of JS timers).
   * Checks package guard, skips banners/ads/FlowOS UI, clicks real matching node.
   */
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
            val clicked = clickNodeOrParent(match) || tapAt(cx.toFloat(), cy.toFloat())
            if (clicked) {
              callback(mapOf("ok" to true, "label" to label, "x" to cx, "y" to cy, "attempt" to attempt))
              return
            }
          }
        }

        if (attempt < safeAttempts) {
          handler.postDelayed(this, intervalMs.coerceAtLeast(200L))
        } else {
          val reason = if (currentPkg != targetPackage) "target_package_not_foreground:$currentPkg" else "no_matching_node"
          callback(mapOf("ok" to false, "reason" to reason, "attempt" to attempt))
        }
      }
    }

    handler.postDelayed(pollRunnable, initialDelayMs.coerceAtLeast(0L))
  }

  private fun findSmartNode(
    node: AccessibilityNodeInfo?,
    queryKeywords: List<String>,
    skipKeywords: List<String>
  ): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    val isEditNode = node.isEditable || cls.contains("edittext")
    val rawText = node.text?.toString()?.trim().orEmpty()
    val rawDesc = node.contentDescription?.toString()?.trim().orEmpty()
    val combined = "$rawText $rawDesc".trim().lowercase()

    val isSkipped = skipKeywords.any { kw ->
      if (kw == "ad") Regex("\\bad\\b").containsMatchIn(combined) else combined.contains(kw)
    }

    if (!isEditNode && node.isClickable && !isSkipped && combined.isNotEmpty()) {
      val rect = Rect()
      node.getBoundsInScreen(rect)
      val height = rect.bottom - rect.top
      val matchesQuery = queryKeywords.any { kw -> combined.contains(kw) }
      val longEnough = rawText.length > 18 || rawDesc.length > 18
      if (rect.top > 350 && height > 120 && (matchesQuery || longEnough)) {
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
