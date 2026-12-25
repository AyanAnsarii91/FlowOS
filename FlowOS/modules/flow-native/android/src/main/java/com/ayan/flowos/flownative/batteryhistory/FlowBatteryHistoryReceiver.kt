package com.ayan.flowos.flownative.batteryhistory

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Logs charging sessions locally in SharedPreferences (capped at last 50 sessions).
 */
class FlowBatteryHistoryReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return
    val action = intent.action ?: return
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val info = readBatterySnapshot(context)
    val now = System.currentTimeMillis()

    if (action == Intent.ACTION_POWER_CONNECTED) {
      prefs.edit()
        .putLong(KEY_START_TS, now)
        .putInt(KEY_START_PCT, info.first)
        .putString(KEY_PLUGGED_TYPE, info.second)
        .apply()
      return
    }

    if (action == Intent.ACTION_POWER_DISCONNECTED) {
      val startTs = prefs.getLong(KEY_START_TS, 0L)
      if (startTs <= 0L) return
      val startPct = prefs.getInt(KEY_START_PCT, info.first)
      val plugged = prefs.getString(KEY_PLUGGED_TYPE, info.second) ?: "unknown"
      val durationMin = ((now - startTs) / 60000.0).coerceAtLeast(0.0)
      val gained = (info.first - startPct).coerceAtLeast(0)
      val pctPerMin = if (durationMin > 0.2) (gained / durationMin) else 0.0

      try {
        val raw = prefs.getString(KEY_SESSIONS, "[]") ?: "[]"
        val arr = JSONArray(raw)
        val entry = JSONObject()
          .put("startTs", startTs)
          .put("endTs", now)
          .put("startPct", startPct)
          .put("endPct", info.first)
          .put("percentGained", gained)
          .put("durationMin", (durationMin * 10.0).roundToInt() / 10.0)
          .put("pctPerMin", (pctPerMin * 100.0).roundToInt() / 100.0)
          .put("pluggedType", plugged)

        val updated = JSONArray()
        updated.put(entry)
        for (i in 0 until arr.length()) {
          if (updated.length() >= MAX_SESSIONS) break
          updated.put(arr.get(i))
        }
        prefs.edit()
          .putString(KEY_SESSIONS, updated.toString())
          .remove(KEY_START_TS)
          .remove(KEY_START_PCT)
          .remove(KEY_PLUGGED_TYPE)
          .apply()
      } catch (_: Throwable) {
        prefs.edit().remove(KEY_START_TS).apply()
      }
    }
  }

  companion object {
    const val PREFS_NAME = "flowos_battery_history"
    const val KEY_SESSIONS = "sessions"
    const val KEY_START_TS = "open_start_ts"
    const val KEY_START_PCT = "open_start_pct"
    const val KEY_PLUGGED_TYPE = "open_plugged_type"
    private const val MAX_SESSIONS = 50

    fun readBatterySnapshot(context: Context): Pair<Int, String> {
      val bIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val level = bIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = bIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
      val pct = if (level >= 0 && scale > 0) ((level * 100f) / scale).roundToInt().coerceIn(0, 100) else -1
      val plugged = when (bIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) {
        BatteryManager.BATTERY_PLUGGED_AC -> "ac"
        BatteryManager.BATTERY_PLUGGED_USB -> "usb"
        BatteryManager.BATTERY_PLUGGED_WIRELESS -> "wireless"
        else -> "none"
      }
      return Pair(pct, plugged)
    }
  }
}
