package com.ayan.flowos.flownative

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.Build
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class FlowAccessibilityService : AccessibilityService() {
  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    // Event-driven hooks intentionally minimal to save battery
  }

  override fun onInterrupt() {
    // No-op
  }

  override fun onUnbind(intent: android.content.Intent?): Boolean {
    if (instance === this) instance = null
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    super.onDestroy()
  }

  fun performScroll(direction: String): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false

    val metrics = resources.displayMetrics
    val centerX = metrics.widthPixels * 0.5f
    val height = metrics.heightPixels.toFloat()

    val isDown = direction.equals("down", ignoreCase = true)
    val startY = if (isDown) height * 0.78f else height * 0.25f
    val endY = if (isDown) height * 0.22f else height * 0.78f

    val path = Path().apply {
      moveTo(centerX, startY)
      lineTo(centerX, endY)
    }

    val stroke = GestureDescription.StrokeDescription(path, 0L, 280L)
    val gesture = GestureDescription.Builder().addStroke(stroke).build()
    return dispatchGesture(gesture, null, null)
  }

  fun clickNodeByLabels(labels: List<String>): Boolean {
    val root = rootInActiveWindow ?: return false
    val normalizedLabels = labels.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    if (normalizedLabels.isEmpty()) return false

    val matchedNode = findMatchingNode(root, normalizedLabels) ?: return false
    return clickNodeOrParent(matchedNode)
  }

  private fun findMatchingNode(
    node: AccessibilityNodeInfo?,
    targets: List<String>
  ): AccessibilityNodeInfo? {
    if (node == null) return null

    val nodeText = node.text?.toString()?.trim()?.lowercase().orEmpty()
    val nodeDesc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()

    if (targets.any { target -> nodeText == target || nodeDesc == target || nodeText.contains(target) || nodeDesc.contains(target) }) {
      return node
    }

    for (i in 0 until node.childCount) {
      val found = findMatchingNode(node.getChild(i), targets)
      if (found != null) return found
    }
    return null
  }

  private fun clickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
    var current: AccessibilityNodeInfo? = node
    var depth = 0
    while (current != null && depth < 5) {
      if (current.isClickable && current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
        return true
      }
      current = current.parent
      depth += 1
    }
    return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
  }

  companion object {
    @Volatile
    var instance: FlowAccessibilityService? = null
  }
}
