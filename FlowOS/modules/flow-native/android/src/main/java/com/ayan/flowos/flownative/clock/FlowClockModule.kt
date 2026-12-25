package com.ayan.flowos.flownative.clock
import android.content.Intent
import android.provider.AlarmClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Lightweight Android Clock bridge for hands-free alarm and timer creation.
 */
class FlowClockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowClock")

    AsyncFunction("setAlarm") { hour: Int, minute: Int, message: String?, skipUi: Boolean? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val safeHour = hour.coerceIn(0, 23)
        val safeMin = minute.coerceIn(0, 59)
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
          putExtra(AlarmClock.EXTRA_HOUR, safeHour)
          putExtra(AlarmClock.EXTRA_MINUTES, safeMin)
          putExtra(AlarmClock.EXTRA_MESSAGE, message?.trim().takeUnless { it.isNullOrEmpty() } ?: "FlowOS Alarm")
          putExtra(AlarmClock.EXTRA_SKIP_UI, skipUi ?: true)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction mapOf("ok" to true, "hour" to safeHour, "minute" to safeMin)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "set_alarm_error"))
      }
    }

    AsyncFunction("setTimer") { seconds: Int, message: String?, skipUi: Boolean? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val safeSec = seconds.coerceIn(1, 86400)
        val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
          putExtra(AlarmClock.EXTRA_LENGTH, safeSec)
          putExtra(AlarmClock.EXTRA_MESSAGE, message?.trim().takeUnless { it.isNullOrEmpty() } ?: "FlowOS Timer")
          putExtra(AlarmClock.EXTRA_SKIP_UI, skipUi ?: true)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction mapOf("ok" to true, "seconds" to safeSec)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "set_timer_error"))
      }
    }
  }
}
