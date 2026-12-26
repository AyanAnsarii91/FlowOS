package com.ayan.flowos.flownative.exactalarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Exact Doze-safe AlarmManager scheduler with graceful fallback on API 31+.
 */
class FlowExactAlarmModule : Module() {
  private fun buildPendingIntent(context: Context, id: Int, title: String, message: String): PendingIntent {
    val intent = Intent(context, FlowExactAlarmReceiver::class.java).apply {
      putExtra(FlowExactAlarmReceiver.EXTRA_ID, id)
      putExtra(FlowExactAlarmReceiver.EXTRA_TITLE, title)
      putExtra(FlowExactAlarmReceiver.EXTRA_MESSAGE, message)
    }
    return PendingIntent.getBroadcast(
      context,
      id,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  override fun definition() = ModuleDefinition {
    Name("FlowExactAlarm")

    AsyncFunction("scheduleExactAlarm") { id: Int, triggerAtMs: Double, title: String, message: String? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val whenMs = triggerAtMs.toLong().coerceAtLeast(System.currentTimeMillis() + 1000L)
        val pending = buildPendingIntent(context, id, title.trim(), message?.trim().orEmpty())

        val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, whenMs, pending)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, whenMs, pending)
        } else {
          am.setExact(AlarmManager.RTC_WAKEUP, whenMs, pending)
        }
        return@AsyncFunction mapOf("ok" to true, "id" to id, "exact" to canExact, "triggerAtMs" to whenMs)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "alarm_error"))
      }
    }

    AsyncFunction("cancelExactAlarm") { id: Int ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, FlowExactAlarmReceiver::class.java)
        val existing = PendingIntent.getBroadcast(
          context,
          id,
          intent,
          PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        if (existing != null) {
          am.cancel(existing)
          existing.cancel()
        }
        return@AsyncFunction mapOf("ok" to true, "id" to id)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "cancel_error"))
      }
    }

    AsyncFunction("openExactAlarmSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@AsyncFunction false
      return@AsyncFunction try {
        val intent = Intent(
          Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
          Uri.parse("package:${context.packageName}")
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("scheduleExactTrigger") { id: String, epochMs: Double, payloadJson: String? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        FlowTriggerStore.schedule(context, id.trim(), epochMs.toLong(), payloadJson ?: "{}")
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "trigger_schedule_error"))
      }
    }

    AsyncFunction("cancelTrigger") { id: String ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction FlowTriggerStore.cancel(context, id.trim())
    }

    AsyncFunction("listTriggers") {
      val context = appContext.reactContext ?: return@AsyncFunction "[]"
      return@AsyncFunction FlowTriggerStore.listJson(context)
    }
  }
}
