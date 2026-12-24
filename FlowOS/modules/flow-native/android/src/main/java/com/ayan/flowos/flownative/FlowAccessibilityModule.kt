package com.ayan.flowos.flownative

import android.content.Intent
import android.provider.Settings
import android.text.TextUtils
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlowAccessibilityModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowAccessibility")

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
        return@AsyncFunction service.tapAt(x.toFloat(), y.toFloat())
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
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
  }
}
