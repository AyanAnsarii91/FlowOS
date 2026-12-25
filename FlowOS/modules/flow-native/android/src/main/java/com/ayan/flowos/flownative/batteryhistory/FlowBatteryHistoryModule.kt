package com.ayan.flowos.flownative.batteryhistory

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import java.util.Calendar
import kotlin.math.roundToInt

/**
 * Exposes logged charging history stats and live battery health/temperature.
 */
class FlowBatteryHistoryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowBatteryHistory")

    AsyncFunction("getChargingHistory") { limit: Int? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "sessions" to emptyList<Map<String, Any>>())
      return@AsyncFunction try {
        val prefs = context.getSharedPreferences(FlowBatteryHistoryReceiver.PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(FlowBatteryHistoryReceiver.KEY_SESSIONS, "[]") ?: "[]"
        val arr = JSONArray(raw)
        val maxItems = (limit ?: 20).coerceIn(1, 50)

        val cal = Calendar.getInstance().apply {
          set(Calendar.HOUR_OF_DAY, 0)
          set(Calendar.MINUTE, 0)
          set(Calendar.SECOND, 0)
          set(Calendar.MILLISECOND, 0)
        }
        val dayStartMs = cal.timeInMillis

        val sessions = mutableListOf<Map<String, Any>>()
        var todayCount = 0
        var totalMinToday = 0.0
        var rateSum = 0.0
        var rateCount = 0

        for (i in 0 until arr.length()) {
          val o = arr.optJSONObject(i) ?: continue
          val endTs = o.optLong("endTs", 0L)
          val durMin = o.optDouble("durationMin", 0.0)
          val rate = o.optDouble("pctPerMin", 0.0)
          if (endTs >= dayStartMs) {
            todayCount += 1
            totalMinToday += durMin
          }
          if (rate > 0.0) {
            rateSum += rate
            rateCount += 1
          }
          if (sessions.size < maxItems) {
            sessions.add(
              mapOf(
                "startTs" to o.optLong("startTs", 0L),
                "endTs" to endTs,
                "startPct" to o.optInt("startPct", 0),
                "endPct" to o.optInt("endPct", 0),
                "percentGained" to o.optInt("percentGained", 0),
                "durationMin" to durMin,
                "pctPerMin" to rate,
                "pluggedType" to o.optString("pluggedType", "unknown")
              )
            )
          }
        }
        val avgRate = if (rateCount > 0) ((rateSum / rateCount) * 100.0).roundToInt() / 100.0 else 0.0
        mapOf(
          "ok" to true,
          "sessions" to sessions,
          "todaySessions" to todayCount,
          "avgPctPerMin" to avgRate,
          "totalMinutesToday" to ((totalMinToday * 10.0).roundToInt() / 10.0)
        )
      } catch (err: Throwable) {
        mapOf("ok" to false, "sessions" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "history_error"))
      }
    }

    AsyncFunction("getCurrentBatteryInfo") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "percent" to -1, "isCharging" to false)
      return@AsyncFunction try {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val pct = if (level >= 0 && scale > 0) ((level * 100f) / scale).roundToInt().coerceIn(0, 100) else -1
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val pluggedType = when (intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) {
          BatteryManager.BATTERY_PLUGGED_AC -> "ac"
          BatteryManager.BATTERY_PLUGGED_USB -> "usb"
          BatteryManager.BATTERY_PLUGGED_WIRELESS -> "wireless"
          else -> "none"
        }
        val tempC = (intent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10.0
        val health = when (intent?.getIntExtra(BatteryManager.EXTRA_HEALTH, BatteryManager.BATTERY_HEALTH_UNKNOWN)) {
          BatteryManager.BATTERY_HEALTH_GOOD -> "good"
          BatteryManager.BATTERY_HEALTH_OVERHEAT -> "overheat"
          BatteryManager.BATTERY_HEALTH_DEAD -> "dead"
          BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "over_voltage"
          BatteryManager.BATTERY_HEALTH_COLD -> "cold"
          else -> "unknown"
        }
        mapOf("ok" to true, "percent" to pct, "isCharging" to isCharging, "pluggedType" to pluggedType, "tempC" to tempC, "health" to health)
      } catch (err: Throwable) {
        mapOf("ok" to false, "percent" to -1, "isCharging" to false, "reason" to (err.message ?: "battery_error"))
      }
    }

    AsyncFunction("clearChargingHistory") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      return@AsyncFunction try {
        context.getSharedPreferences(FlowBatteryHistoryReceiver.PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .remove(FlowBatteryHistoryReceiver.KEY_SESSIONS)
          .apply()
        mapOf("ok" to true)
      } catch (_: Throwable) {
        mapOf("ok" to false)
      }
    }
  }
}
