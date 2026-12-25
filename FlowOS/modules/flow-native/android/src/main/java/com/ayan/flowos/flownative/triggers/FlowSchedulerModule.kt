package com.ayan.flowos.flownative.triggers

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Schedules and cancels background reminder notifications via AlarmManager.setAndAllowWhileIdle
 * (Doze-safe without restricted exact-alarm crashes on API 31+).
 */
class FlowSchedulerModule : Module() {
  private fun buildPendingIntent(context: Context, id: Int, title: String, body: String): PendingIntent {
    val intent = Intent(context, FlowReminderReceiver::class.java).apply {
      putExtra(FlowReminderReceiver.EXTRA_ID, id)
      putExtra(FlowReminderReceiver.EXTRA_TITLE, title)
      putExtra(FlowReminderReceiver.EXTRA_BODY, body)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getBroadcast(context, id, intent, flags)
  }

  override fun definition() = ModuleDefinition {
    Name("FlowScheduler")

    AsyncFunction("scheduleReminder") { id: Int, triggerAtMs: Double, title: String, body: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val triggerMs = triggerAtMs.toLong().coerceAtLeast(System.currentTimeMillis() + 1000L)
        val pending = buildPendingIntent(context, id, title.trim(), body.trim())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pending)
        } else {
          am.set(AlarmManager.RTC_WAKEUP, triggerMs, pending)
        }
        return@AsyncFunction mapOf("ok" to true, "id" to id, "triggerAtMs" to triggerMs)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "schedule_error"))
      }
    }

    AsyncFunction("cancelReminder") { id: Int ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, FlowReminderReceiver::class.java)
        val flags = PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        val existing = PendingIntent.getBroadcast(context, id, intent, flags)
        if (existing != null) {
          am.cancel(existing)
          existing.cancel()
        }
        return@AsyncFunction mapOf("ok" to true, "id" to id)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "cancel_error"))
      }
    }
  }
}
