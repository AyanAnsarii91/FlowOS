package com.ayan.flowos.flownative.accessibility
import android.accessibilityservice.AccessibilityService
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Separate module for screen lock and screenshot global actions so FlowAutomationRunner.kt stays clean.
 */
class FlowGlobalActionsModule : Module() {
  private fun runAction(actionCode: Int): Map<String, Any?> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
      return mapOf("ok" to false, "reason" to "api_below_28")
    }
    val service = FlowAccessibilityService.instance
      ?: return mapOf("ok" to false, "reason" to "accessibility_disabled")
    return try {
      val ok = service.performGlobalAction(actionCode)
      if (ok) mapOf("ok" to true) else mapOf("ok" to false, "reason" to "action_rejected")
    } catch (err: Throwable) {
      mapOf("ok" to false, "reason" to (err.message ?: "global_action_error"))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowGlobalActions")

    AsyncFunction("lockScreen") {
      return@AsyncFunction runAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)
    }

    AsyncFunction("takeScreenshot") {
      return@AsyncFunction runAction(AccessibilityService.GLOBAL_ACTION_TAKE_SCREENSHOT)
    }
  }
}
