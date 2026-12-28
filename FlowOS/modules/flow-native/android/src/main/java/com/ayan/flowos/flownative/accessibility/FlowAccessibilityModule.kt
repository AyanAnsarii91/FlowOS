package com.ayan.flowos.flownative.accessibility
import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlowAccessibilityModule : Module() {
  private var packageReceiver: BroadcastReceiver? = null
  private var registeredContext: Context? = null

  private fun registerPackageListener(context: Context) {
    if (packageReceiver != null) return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context?, intent: Intent?) {
        if (intent?.action != Intent.ACTION_PACKAGE_ADDED) return
        val pkgName = intent.data?.schemeSpecificPart?.trim().orEmpty()
        if (pkgName.isEmpty()) return
        val isUpdate = intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)
        val label = try {
          val pm = ctx?.packageManager ?: context.packageManager
          val appInfo = pm.getApplicationInfo(pkgName, 0)
          pm.getApplicationLabel(appInfo)?.toString().orEmpty()
        } catch (_: Throwable) {
          pkgName
        }
        try {
          sendEvent(
            "onPackageInstalled",
            mapOf(
              "packageName" to pkgName,
              "label" to label,
              "isUpdate" to isUpdate,
              "timestamp" to System.currentTimeMillis()
            )
          )
        } catch (_: Throwable) {
          // Ignore if JS bridge is detached
        }
      }
    }

    val filter = IntentFilter(Intent.ACTION_PACKAGE_ADDED).apply {
      addDataScheme("package")
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
      } else {
        context.registerReceiver(receiver, filter)
      }
      packageReceiver = receiver
      registeredContext = context
    } catch (_: Throwable) {
      packageReceiver = null
      registeredContext = null
    }
  }

  private fun unregisterPackageListener() {
    val receiver = packageReceiver ?: return
    try {
      registeredContext?.unregisterReceiver(receiver)
    } catch (_: Throwable) {
      // Safe ignore if already unregistered
    }
    packageReceiver = null
    registeredContext = null
  }

  override fun definition() = ModuleDefinition {
    Name("FlowAccessibility")

    Events("onPackageInstalled", "onPanicStop", "onWindowChanged", "onUserTouchOverride")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { registerPackageListener(it) }
      FlowAccessibilityWatcher.onPanicStop = { ts ->
        try { sendEvent("onPanicStop", mapOf("timestamp" to ts)) } catch (_: Throwable) {}
      }
      FlowAccessibilityWatcher.onWindowChanged = { payload ->
        try { sendEvent("onWindowChanged", payload) } catch (_: Throwable) {}
      }
      FlowAccessibilityWatcher.onUserTouchOverride = { payload ->
        try { sendEvent("onUserTouchOverride", payload) } catch (_: Throwable) {}
      }
    }

    OnDestroy {
      unregisterPackageListener()
      FlowAccessibilityWatcher.cleanup()
    }

    AsyncFunction("isEnabled") {
      try {
        if (FlowAccessibilityService.instance != null) return@AsyncFunction true
        val context = appContext.reactContext ?: return@AsyncFunction false
        val enabledServices = Settings.Secure.getString(
          context.contentResolver,
          Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return@AsyncFunction false

        val expected = "${context.packageName}/${FlowAccessibilityService::class.java.name}"
        val splitter = TextUtils.SimpleStringSplitter(':')
        splitter.setString(enabledServices)
        while (splitter.hasNext()) {
          if (splitter.next().equals(expected, ignoreCase = true)) return@AsyncFunction true
        }
        return@AsyncFunction false
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("openAccessibilitySettings") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction null
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      } catch (_: Throwable) {
        // Safe fallback
      }
      null
    }

    AsyncFunction("getScreenTree") {
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction "[]"
        return@AsyncFunction service.getScreenTreeJson()
      } catch (_: Throwable) {
        return@AsyncFunction "[]"
      }
    }

    AsyncFunction("tapAt") { x: Double, y: Double ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.tapAt(x.toFloat(), y.toFloat(), 100L)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("tapAtWithResult") { x: Double, y: Double, durationMs: Double?, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) {
        promise.resolve(mapOf("ok" to false, "completed" to false, "cancelled" to false, "reason" to "accessibility_disabled"))
        return@AsyncFunction null
      }
      service.tapAtWithResult(x.toFloat(), y.toFloat(), (durationMs ?: 100.0).toLong()) { res ->
        promise.resolve(res)
      }
      null
    }

    AsyncFunction("getDisplayInsets") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("width" to 0, "height" to 0, "hasCutout" to false, "insets" to mapOf("top" to 0, "bottom" to 0, "left" to 0, "right" to 0))
      return@AsyncFunction FlowAccessibilityHelpers.getDisplayMetricsAndCutout(context)
    }

    AsyncFunction("captureFrameAndTree") { maxNodes: Int?, quality: Int?, maxWidth: Int?, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) {
        promise.resolve(mapOf("ok" to false, "base64" to "", "tree" to "[]", "reason" to "accessibility_disabled"))
        return@AsyncFunction null
      }
      FlowAccessibilityHelpers.captureFrameAndTree(service, maxNodes ?: 120, quality ?: 50, maxWidth ?: 540) { res ->
        promise.resolve(res)
      }
      null
    }

    AsyncFunction("pasteText") { text: String ->
      val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
      return@AsyncFunction FlowAccessibilityWatcher.typeWithClipboardFallback(service, text)
    }

    AsyncFunction("swipe") { x1: Double, y1: Double, x2: Double, y2: Double, durationMs: Double ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.performSwipe(x1.toFloat(), y1.toFloat(), x2.toFloat(), y2.toFloat(), durationMs.toLong())
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("scroll") { direction: String ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.performScroll(direction)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("clickButtonByText") { labels: List<String>, skipEditable: Boolean ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.clickNodeByLabels(labels, skipEditable)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("typeText") { text: String ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.typeTextIntoFocusedOrEditable(text)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("typeTextIntoTarget") { text: String, target: String?, byViewId: Boolean ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.typeTextIntoTarget(text, target, byViewId)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("clickByViewId") { viewId: String ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.clickByViewId(viewId)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("longClickNodeByLabelOrId") { query: String, isViewId: Boolean ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.longClickNodeByLabelOrId(query, isViewId)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("globalAction") { action: String ->
      try {
        val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
        return@AsyncFunction service.performNamedGlobalAction(action)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("launchAppByPackage") { packageName: String ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val service = FlowAccessibilityService.instance
        if (service != null) return@AsyncFunction service.launchAppByPackage(packageName)
        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
          ?: return@AsyncFunction false
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launchIntent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("nativeDelay") { ms: Double, promise: Promise ->
      val safeMs = ms.toLong().coerceIn(0L, 30000L)
      Handler(Looper.getMainLooper()).postDelayed({
        promise.resolve(true)
      }, safeMs)
      null
    }

    AsyncFunction("runAutomationSteps") { stepsJson: String, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) {
        promise.resolve("""{"ok":false,"stepIndex":-1,"op":"init","reason":"accessibility_disabled"}""")
        return@AsyncFunction null
      }
      FlowAutomationRunner.run(service, stepsJson) { jsonResult ->
        promise.resolve(jsonResult)
      }
      null
    }

    AsyncFunction("makePhoneCall") { phoneNumber: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "mode" to "none", "reason" to "no_context")
      val clean = phoneNumber.trim()
      if (clean.isEmpty()) {
        return@AsyncFunction mapOf("ok" to false, "mode" to "none", "reason" to "empty_number")
      }
      val uri = Uri.parse("tel:$clean")
      val hasCallPerm = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.CALL_PHONE
      ) == PackageManager.PERMISSION_GRANTED
      try {
        val action = if (hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val intent = Intent(action, uri).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction mapOf(
          "ok" to true,
          "mode" to if (hasCallPerm) "call" else "dial"
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf(
          "ok" to false,
          "mode" to if (hasCallPerm) "call" else "dial",
          "reason" to (err.message ?: "call_failed")
        )
      }
    }

    AsyncFunction("launchIntent") { action: String, uri: String?, packageName: String? ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val intent = Intent(action).apply {
          if (!uri.isNullOrBlank()) data = Uri.parse(uri)
          if (!packageName.isNullOrBlank()) `package` = packageName
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("isPackageInstalled") { packageName: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("installed" to false)
      val clean = packageName.trim()
      if (clean.isEmpty()) return@AsyncFunction mapOf("installed" to false)
      try {
        val pm = context.packageManager
        val appInfo = pm.getApplicationInfo(clean, 0)
        val label = pm.getApplicationLabel(appInfo)?.toString().orEmpty()
        return@AsyncFunction mapOf("installed" to true, "label" to label)
      } catch (_: Throwable) {
        return@AsyncFunction mapOf("installed" to false)
      }
    }

    AsyncFunction("performDelayedSmartTap") {
      targetPackage: String,
      queryKeywords: List<String>,
      skipKeywords: List<String>,
      initialDelayMs: Int,
      maxAttempts: Int,
      intervalMs: Int,
      promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) {
        promise.resolve(mapOf("ok" to false, "reason" to "accessibility_disabled"))
        return@AsyncFunction null
      }
      service.performDelayedSmartTap(
        targetPackage = targetPackage,
        queryKeywords = queryKeywords,
        skipKeywords = skipKeywords,
        initialDelayMs = initialDelayMs.toLong(),
        maxAttempts = maxAttempts,
        intervalMs = intervalMs.toLong()
      ) { result ->
        promise.resolve(result)
      }
      null
    }

    AsyncFunction("pinch") { cx: Double, cy: Double, startDist: Double, endDist: Double, durationMs: Double? ->
      val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
      return@AsyncFunction try {
        FlowAccessibilityWatcher.performPinch(service, cx.toFloat(), cy.toFloat(), startDist.toFloat(), endDist.toFloat(), (durationMs ?: 320.0).toLong())
      } catch (_: Throwable) { false }
    }

    AsyncFunction("typeTextWithClipboardFallback") { text: String ->
      val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
      return@AsyncFunction FlowAccessibilityWatcher.typeWithClipboardFallback(service, text)
    }

    AsyncFunction("findNodes") { query: String?, maxResults: Int? ->
      val service = FlowAccessibilityService.instance ?: return@AsyncFunction "[]"
      return@AsyncFunction try {
        FlowAccessibilityWatcher.findNodesJson(service, query.orEmpty(), maxResults ?: 25)
      } catch (_: Throwable) { "[]" }
    }

    AsyncFunction("performImeAction") {
      val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
      return@AsyncFunction try {
        FlowAccessibilityWatcher.performImeAction(service)
      } catch (_: Throwable) { false }
    }

    AsyncFunction("triggerPanicStop") {
      val ts = FlowAccessibilityWatcher.triggerPanicStopNow()
      return@AsyncFunction mapOf("ok" to true, "timestamp" to ts)
    }

    AsyncFunction("longPressAt") { x: Double, y: Double, holdMs: Double?, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) { promise.resolve(mapOf("ok" to false, "reason" to "accessibility_disabled")); return@AsyncFunction null }
      FlowAccessibilityGestures.longPressAt(service, x.toFloat(), y.toFloat(), (holdMs ?: 600.0).toLong()) { res -> promise.resolve(res) }
      null
    }

    AsyncFunction("dragFromTo") { x1: Double, y1: Double, x2: Double, y2: Double, durationMs: Double?, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) { promise.resolve(mapOf("ok" to false, "reason" to "accessibility_disabled")); return@AsyncFunction null }
      FlowAccessibilityGestures.dragFromTo(service, x1.toFloat(), y1.toFloat(), x2.toFloat(), y2.toFloat(), (durationMs ?: 450.0).toLong()) { res -> promise.resolve(res) }
      null
    }

    AsyncFunction("batchTapSequence") { pointsJson: String, delayMs: Double?, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) { promise.resolve(mapOf("ok" to false, "completedCount" to 0, "reason" to "accessibility_disabled")); return@AsyncFunction null }
      FlowAccessibilityGestures.batchTapSequence(service, pointsJson, (delayMs ?: 220.0).toLong()) { res -> promise.resolve(res) }
      null
    }

    AsyncFunction("clickNodeById") { nodeId: String ->
      val service = FlowAccessibilityService.instance ?: return@AsyncFunction false
      return@AsyncFunction try { FlowAccessibilityGestures.clickNodeById(service, nodeId) } catch (_: Throwable) { false }
    }

    AsyncFunction("clickNearestClickable") { x: Double, y: Double, promise: Promise ->
      val service = FlowAccessibilityService.instance
      if (service == null) { promise.resolve(mapOf("ok" to false, "reason" to "accessibility_disabled")); return@AsyncFunction null }
      FlowAccessibilityGestures.clickNearestClickable(service, x.toFloat(), y.toFloat()) { res -> promise.resolve(res) }
      null
    }
  }
}
