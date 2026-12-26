package com.ayan.flowos.flownative.exactalarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/**
 * SharedPreferences-backed registry of exact triggers so alarms survive device reboots
 * via FlowBootReceiver.
 */
object FlowTriggerStore {
  private const val PREFS = "flowos_exact_triggers"
  private const val KEY = "triggers_json"

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun readAll(context: Context): JSONObject = try {
    JSONObject(prefs(context).getString(KEY, "{}") ?: "{}")
  } catch (_: Throwable) {
    JSONObject()
  }

  private fun writeAll(context: Context, obj: JSONObject) {
    prefs(context).edit().putString(KEY, obj.toString()).apply()
  }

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

  fun schedule(context: Context, id: String, epochMs: Long, payloadJson: String): Map<String, Any?> {
    val reqCode = id.hashCode() and 0x7fffffff
    val payload = try { JSONObject(payloadJson) } catch (_: Throwable) { JSONObject() }
    val title = payload.optString("title", payload.optString("label", "FlowOS Reminder")).ifBlank { "FlowOS Reminder" }
    val message = payload.optString("message", payload.optString("body", ""))
    val whenMs = epochMs.coerceAtLeast(System.currentTimeMillis() + 1000L)

    val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val pending = buildPendingIntent(context, reqCode, title, message)
    val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
    if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, whenMs, pending)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, whenMs, pending)
    } else {
      am.setExact(AlarmManager.RTC_WAKEUP, whenMs, pending)
    }

    val all = readAll(context)
    all.put(
      id,
      JSONObject()
        .put("id", id)
        .put("epochMs", whenMs)
        .put("payloadJson", payload.toString())
        .put("reqCode", reqCode)
    )
    writeAll(context, all)
    return mapOf("ok" to true, "id" to id, "exact" to canExact, "epochMs" to whenMs)
  }

  fun cancel(context: Context, id: String): Map<String, Any?> {
    val all = readAll(context)
    val item = all.optJSONObject(id)
    val reqCode = item?.optInt("reqCode", id.hashCode() and 0x7fffffff) ?: (id.hashCode() and 0x7fffffff)
    try {
      val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val existing = PendingIntent.getBroadcast(
        context,
        reqCode,
        Intent(context, FlowExactAlarmReceiver::class.java),
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
      )
      if (existing != null) { am.cancel(existing); existing.cancel() }
    } catch (_: Throwable) {}
    all.remove(id)
    writeAll(context, all)
    return mapOf("ok" to true, "id" to id)
  }

  fun listJson(context: Context): String {
    val all = readAll(context)
    val out = JSONArray()
    val keys = all.keys()
    while (keys.hasNext()) {
      val k = keys.next()
      all.optJSONObject(k)?.let { out.put(it) }
    }
    return out.toString()
  }

  fun rescheduleAll(context: Context) {
    val all = readAll(context)
    val now = System.currentTimeMillis()
    val keys = mutableListOf<String>()
    all.keys().forEach { keys.add(it) }
    for (k in keys) {
      val item = all.optJSONObject(k) ?: continue
      val epochMs = item.optLong("epochMs", 0L)
      if (epochMs <= now) {
        all.remove(k)
        continue
      }
      try {
        schedule(context, k, epochMs, item.optString("payloadJson", "{}"))
      } catch (_: Throwable) {}
    }
    writeAll(context, all)
  }
}
