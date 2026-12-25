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
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject

/**
 * Background-safe Android Handler step runner for universal multi-step UI automations.
 * Runs completely independent of JS setTimeout / AppState background throttling.
 */
object FlowAutomationRunner {
  private val mainHandler = Handler(Looper.getMainLooper())

  private fun safeRecycle(node: AccessibilityNodeInfo?) {
    if (node == null) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      @Suppress("DEPRECATION")
      try { node.recycle() } catch (_: Throwable) {}
    }
  }

  private fun norm(s: String?): String =
    s?.trim()?.lowercase()?.replace('w', 'v').orEmpty()

  private fun jsonArrayToList(arr: JSONArray?): List<String> {
    if (arr == null) return emptyList()
    val out = mutableListOf<String>()
    for (i in 0 until arr.length()) {
      val v = arr.optString(i).trim()
      if (v.isNotEmpty()) out.add(v)
    }
    return out
  }

  private fun resultJson(
    ok: Boolean,
    stepIndex: Int,
    op: String,
    reason: String? = null,
    label: String? = null,
    pkg: String? = null
  ): String {
    val obj = JSONObject()
      .put("ok", ok)
      .put("stepIndex", stepIndex)
      .put("op", op)
    if (!reason.isNullOrEmpty()) obj.put("reason", reason)
    if (!label.isNullOrEmpty()) obj.put("label", label)
    if (!pkg.isNullOrEmpty()) obj.put("pkg", pkg)
    return obj.toString()
  }

  private fun nodeLabel(node: AccessibilityNodeInfo): String {
    val t = node.text?.toString()?.trim().orEmpty()
    val d = node.contentDescription?.toString()?.trim().orEmpty()
    return "$t $d".trim()
  }

  private fun matchesViewIds(node: AccessibilityNodeInfo, ids: List<String>): Boolean {
    if (ids.isEmpty()) return false
    val vid = node.viewIdResourceName.orEmpty().lowercase()
    if (vid.isEmpty()) return false
    return ids.any { raw ->
      val q = raw.lowercase()
      vid == q || vid.endsWith(":id/$q") || vid.endsWith("/$q")
    }
  }

  private fun matchesTexts(node: AccessibilityNodeInfo, texts: List<String>, fuzzy: Boolean): Boolean {
    if (texts.isEmpty()) return false
    val rawText = node.text?.toString()?.trim().orEmpty()
    val rawDesc = node.contentDescription?.toString()?.trim().orEmpty()
    val nText = norm(rawText)
    val nDesc = norm(rawDesc)
    val combined = "$nText $nDesc".trim()
    if (combined.isEmpty()) return false

    for (raw in texts) {
      val q = norm(raw)
      if (q.isEmpty()) continue
      if (nText == q || nDesc == q || combined.contains(q)) return true
      if (fuzzy) {
        val tokens = q.split(Regex("\\s+")).filter { it.length >= 2 }
        if (tokens.isNotEmpty()) {
          val hits = tokens.count { combined.contains(it) }
          if (hits == tokens.size || (tokens.size > 1 && tokens.any { it.length >= 4 && combined.contains(it) })) {
            return true
          }
        }
      }
    }
    return false
  }

  private fun findNode(
    node: AccessibilityNodeInfo?,
    viewIds: List<String>,
    texts: List<String>,
    fuzzy: Boolean = false,
    requireEditable: Boolean = false
  ): AccessibilityNodeInfo? {
    if (node == null) return null
    val cls = node.className?.toString()?.lowercase().orEmpty()
    val editable = node.isEditable || cls.contains("edittext")
    val matchId = matchesViewIds(node, viewIds)
    val matchTxt = matchesTexts(node, texts, fuzzy)
    val isMatch = if (requireEditable) {
      editable && ((viewIds.isEmpty() && texts.isEmpty()) || matchId || matchTxt)
    } else {
      matchId || matchTxt
    }
    if (isMatch && node.isVisibleToUser) return node

    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      val found = findNode(child, viewIds, texts, fuzzy, requireEditable)
      if (found != null) {
        if (found !== child) safeRecycle(child)
        return found
      }
      safeRecycle(child)
    }
    return null
  }

  private fun resolveCoord(value: Double, size: Float, normalized: Boolean): Float =
    if (normalized) (value.toFloat().coerceIn(0f, 1f) * size) else value.toFloat().coerceIn(0f, size)

  private fun dispatchSafeGesture(
    service: FlowAccessibilityService,
    path: Path,
    durationMs: Long
  ): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    return try {
      val safeDur = durationMs.coerceIn(40L, 2000L)
      val stroke = GestureDescription.StrokeDescription(path, 0L, safeDur)
      service.dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    } catch (_: Throwable) {
      false
    }
  }

  private fun clickNodeOrCenter(service: FlowAccessibilityService, node: AccessibilityNodeInfo): Boolean {
    var cur: AccessibilityNodeInfo? = node
    var depth = 0
    val toRecycle = mutableListOf<AccessibilityNodeInfo>()
    try {
      while (cur != null && depth < 5) {
        if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        val p = cur.parent
        if (p != null) toRecycle.add(p)
        cur = p
        depth += 1
      }
    } finally {
      toRecycle.forEach { safeRecycle(it) }
    }
    val rect = Rect()
    node.getBoundsInScreen(rect)
    val cx = (rect.left + rect.right) / 2f
    val cy = (rect.top + rect.bottom) / 2f
    return if (cx > 0f && cy > 0f) service.tapAt(cx, cy) else false
  }

  fun run(service: FlowAccessibilityService, stepsJson: String, onDone: (String) -> Unit) {
    val steps = try {
      JSONArray(stepsJson)
    } catch (err: Throwable) {
      onDone(resultJson(false, -1, "parse", reason = "invalid_json:${err.message}"))
      return
    }
    if (steps.length() == 0) {
      onDone(resultJson(true, 0, "noop"))
      return
    }

    var idx = 0

    fun executeNext() {
      if (idx >= steps.length()) {
        onDone(resultJson(true, steps.length() - 1, "complete"))
        return
      }
      val stepIndex = idx
      val step = steps.optJSONObject(stepIndex)
      if (step == null) {
        onDone(resultJson(false, stepIndex, "invalid", reason = "null_step"))
        return
      }
      val op = step.optString("op").trim()
      try {
        when (op) {
          "launch" -> {
            val pkg = step.optString("packageName").trim()
            if (pkg.isEmpty()) {
              onDone(resultJson(false, stepIndex, op, reason = "missing_package"))
              return
            }
            val launchIntent = service.packageManager.getLaunchIntentForPackage(pkg)
            if (launchIntent == null) {
              onDone(resultJson(false, stepIndex, op, reason = "app_not_installed", pkg = pkg))
              return
            }
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            service.startActivity(launchIntent)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 150L)
          }

          "sleep" -> {
            val ms = step.optLong("ms", 300L).coerceIn(0L, 15000L)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, ms)
          }

          "waitFor" -> {
            val viewIds = jsonArrayToList(step.optJSONArray("viewIds"))
            val texts = jsonArrayToList(step.optJSONArray("texts"))
            val targetPkg = step.optString("packageName").trim()
            val timeoutMs = step.optLong("timeoutMs", 5000L).coerceIn(300L, 15000L)
            val pollMs = step.optLong("pollMs", 300L).coerceIn(120L, 2000L)
            val deadline = System.currentTimeMillis() + timeoutMs

            fun poll() {
              val root = service.rootInActiveWindow
              val curPkg = root?.packageName?.toString().orEmpty()
              try {
                val pkgOk = targetPkg.isEmpty() || curPkg.equals(targetPkg, ignoreCase = true)
                val needNode = viewIds.isNotEmpty() || texts.isNotEmpty()
                val match = if (root != null && pkgOk && needNode) findNode(root, viewIds, texts, fuzzy = true) else null
                if (root != null && pkgOk && (!needNode || match != null)) {
                  if (match !== root) safeRecycle(match)
                  idx += 1
                  mainHandler.post { executeNext() }
                  return
                }
                if (match !== root) safeRecycle(match)
              } finally {
                safeRecycle(root)
              }
              if (System.currentTimeMillis() >= deadline) {
                onDone(resultJson(false, stepIndex, op, reason = "timeout", pkg = curPkg))
              } else {
                mainHandler.postDelayed({ poll() }, pollMs)
              }
            }
            poll()
          }

          "tap" -> {
            val viewIds = jsonArrayToList(step.optJSONArray("viewIds"))
            val texts = jsonArrayToList(step.optJSONArray("texts"))
            val fuzzy = step.optBoolean("fuzzy", false)
            val optional = step.optBoolean("optional", false)
            val root = service.rootInActiveWindow
            val curPkg = root?.packageName?.toString().orEmpty()
            var ok = false
            var matchedLabel = ""
            try {
              val node = findNode(root, viewIds, texts, fuzzy = fuzzy)
              if (node != null) {
                matchedLabel = nodeLabel(node).take(60)
                ok = clickNodeOrCenter(service, node)
                if (node !== root) safeRecycle(node)
              }
            } finally {
              safeRecycle(root)
            }
            if (!ok && !optional) {
              onDone(resultJson(false, stepIndex, op, reason = "node_not_found", pkg = curPkg))
              return
            }
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 180L)
          }

          "type" -> {
            val viewIds = jsonArrayToList(step.optJSONArray("viewIds"))
            val texts = jsonArrayToList(step.optJSONArray("texts"))
            val value = step.optString("value")
            val clearFirst = step.optBoolean("clearFirst", false)
            val root = service.rootInActiveWindow
            val curPkg = root?.packageName?.toString().orEmpty()
            var ok = false
            try {
              val target = findNode(root, viewIds, texts, fuzzy = true, requireEditable = true)
                ?: root?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
                ?: findNode(root, emptyList(), emptyList(), fuzzy = false, requireEditable = true)
              if (target != null) {
                target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                if (clearFirst) {
                  val clearArgs = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, "")
                  }
                  target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, clearArgs)
                }
                val args = Bundle().apply {
                  putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
                }
                ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                if (target !== root) safeRecycle(target)
              }
            } finally {
              safeRecycle(root)
            }
            if (!ok) {
              onDone(resultJson(false, stepIndex, op, reason = "type_failed", pkg = curPkg))
              return
            }
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 180L)
          }

          "verifyText" -> {
            val viewIds = jsonArrayToList(step.optJSONArray("viewIds"))
            val expected = norm(step.optString("expected"))
            val timeoutMs = step.optLong("timeoutMs", 2500L).coerceIn(200L, 10000L)
            val deadline = System.currentTimeMillis() + timeoutMs

            fun pollVerify() {
              val root = service.rootInActiveWindow
              val curPkg = root?.packageName?.toString().orEmpty()
              var matched = false
              try {
                val node = if (viewIds.isNotEmpty()) findNode(root, viewIds, emptyList()) else null
                if (node != null) {
                  matched = norm(nodeLabel(node)).contains(expected)
                  if (node !== root) safeRecycle(node)
                } else if (root != null) {
                  val m = findNode(root, emptyList(), listOf(step.optString("expected")), fuzzy = true)
                  if (m != null) {
                    matched = true
                    if (m !== root) safeRecycle(m)
                  }
                }
              } finally {
                safeRecycle(root)
              }
              if (matched) {
                idx += 1
                mainHandler.post { executeNext() }
              } else if (System.currentTimeMillis() >= deadline) {
                onDone(resultJson(false, stepIndex, op, reason = "text_mismatch", pkg = curPkg))
              } else {
                mainHandler.postDelayed({ pollVerify() }, 250L)
              }
            }
            pollVerify()
          }

          "back" -> {
            service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 200L)
          }

          "home" -> {
            service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 200L)
          }

          "notifications" -> {
            service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 280L)
          }

          "quickSettings" -> {
            service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_QUICK_SETTINGS)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 320L)
          }

          "recents" -> {
            service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_RECENTS)
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 280L)
          }

          "swipe" -> {
            val dm = service.resources.displayMetrics
            val w = dm.widthPixels.toFloat()
            val h = dm.heightPixels.toFloat()
            val normalized = step.optBoolean("normalized", true)
            val durMs = step.optLong("durationMs", 280L)
            val dir = step.optString("direction").trim().lowercase()

            val (x1, y1, x2, y2) = if (
              step.has("startX") && step.has("startY") && step.has("endX") && step.has("endY")
            ) {
              listOf(
                resolveCoord(step.optDouble("startX"), w, normalized),
                resolveCoord(step.optDouble("startY"), h, normalized),
                resolveCoord(step.optDouble("endX"), w, normalized),
                resolveCoord(step.optDouble("endY"), h, normalized)
              )
            } else {
              when (dir) {
                "down" -> listOf(w * 0.5f, h * 0.25f, w * 0.5f, h * 0.78f)
                "left" -> listOf(w * 0.85f, h * 0.5f, w * 0.15f, h * 0.5f)
                "right" -> listOf(w * 0.15f, h * 0.5f, w * 0.85f, h * 0.5f)
                else -> listOf(w * 0.5f, h * 0.78f, w * 0.5f, h * 0.25f) // "up"
              }
            }
            val path = Path().apply {
              moveTo(x1, y1)
              lineTo(x2, y2)
            }
            val ok = dispatchSafeGesture(service, path, durMs)
            if (!ok) {
              onDone(resultJson(false, stepIndex, op, reason = "swipe_failed"))
              return
            }
            idx += 1
            mainHandler.postDelayed({ executeNext() }, durMs.coerceIn(100L, 1200L) + 120L)
          }

          "tapAt" -> {
            if (!step.has("x") || !step.has("y")) {
              onDone(resultJson(false, stepIndex, op, reason = "missing_coords"))
              return
            }
            val dm = service.resources.displayMetrics
            val normalized = step.optBoolean("normalized", true)
            val durMs = step.optLong("durationMs", 60L)
            val tx = resolveCoord(step.optDouble("x"), dm.widthPixels.toFloat(), normalized)
            val ty = resolveCoord(step.optDouble("y"), dm.heightPixels.toFloat(), normalized)
            val path = Path().apply { moveTo(tx, ty) }
            val ok = dispatchSafeGesture(service, path, durMs)
            if (!ok) {
              onDone(resultJson(false, stepIndex, op, reason = "tap_failed"))
              return
            }
            idx += 1
            mainHandler.postDelayed({ executeNext() }, 180L)
          }

          else -> {
            onDone(resultJson(false, stepIndex, op, reason = "unsupported_op"))
          }
        }
      } catch (err: Throwable) {
        onDone(resultJson(false, stepIndex, op, reason = err.message ?: "step_exception"))
      }
    }

    mainHandler.post { executeNext() }
  }
}
