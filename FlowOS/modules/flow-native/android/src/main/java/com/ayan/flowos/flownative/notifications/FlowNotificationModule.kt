package com.ayan.flowos.flownative.notifications
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo module bridge for FlowNotificationService.
 */
class FlowNotificationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowNotifications")

    Events("onNotificationReceived", "onNotificationRemoved")

    OnCreate {
      FlowNotificationService.eventCallback = { eventName, payload ->
        try {
          sendEvent(eventName, payload)
        } catch (_: Throwable) {
          // Safe ignore if JS bridge is detached
        }
      }
    }

    OnDestroy {
      FlowNotificationService.eventCallback = null
    }

    AsyncFunction("isNotificationAccessEnabled") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
          ?: return@AsyncFunction false
        val pkg = context.packageName
        return@AsyncFunction flat.contains("$pkg/${FlowNotificationService::class.java.name}") ||
          flat.contains("$pkg/.FlowNotificationService")
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("openNotificationAccessSettings") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("getRecentNotifications") { packageName: String?, limit: Int? ->
      try {
        return@AsyncFunction FlowNotificationService.getRecentJson(packageName, limit ?: 20)
      } catch (_: Throwable) {
        return@AsyncFunction "[]"
      }
    }

    AsyncFunction("clearRecentNotifications") {
      try {
        FlowNotificationService.clearBuffer()
      } catch (_: Throwable) {
        // Safe ignore
      }
      null
    }

    AsyncFunction("drainBufferedEvents") {
      val ctx = appContext.reactContext ?: return@AsyncFunction "[]"
      return@AsyncFunction FlowNotificationService.drainBufferedEvents(ctx)
    }

    AsyncFunction("getActiveNotifications") { limit: Int? ->
      return@AsyncFunction try { FlowNotificationService.getActiveNotificationsJson(limit ?: 25) } catch (_: Throwable) { "[]" }
    }

    AsyncFunction("dismissNotification") { key: String ->
      return@AsyncFunction FlowNotificationService.dismissByKey(key)
    }

    AsyncFunction("triggerAction") { key: String, actionIndex: Int ->
      return@AsyncFunction FlowNotificationService.triggerActionByKey(key, actionIndex)
    }

    AsyncFunction("replyToNotification") { key: String, text: String ->
      return@AsyncFunction FlowNotificationService.replyByKey(key, text)
    }
  }
}
