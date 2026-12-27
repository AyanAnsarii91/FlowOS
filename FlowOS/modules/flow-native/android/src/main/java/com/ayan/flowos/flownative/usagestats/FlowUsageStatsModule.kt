package com.ayan.flowos.flownative.usagestats

import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * App usage and screen-time summary via Android UsageStatsManager.
 */
class FlowUsageStatsModule : Module() {
  private fun hasAccess(context: Context): Boolean {
    return try {
      val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      } else {
        @Suppress("DEPRECATION")
        appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      }
      mode == AppOpsManager.MODE_ALLOWED
    } catch (_: Throwable) {
      false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowUsageStats")

    AsyncFunction("hasUsageAccess") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "granted" to false)
      return@AsyncFunction mapOf("ok" to true, "granted" to hasAccess(context))
    }

    AsyncFunction("hasUsagePermission") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction hasAccess(context)
    }

    AsyncFunction("openUsageAccessSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction try {
        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("getUsageSummary") { hoursBack: Int? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "totalMinutes" to 0, "apps" to emptyList<Map<String, Any>>(), "reason" to "no_context")
      if (!hasAccess(context)) {
        return@AsyncFunction mapOf("ok" to false, "totalMinutes" to 0, "apps" to emptyList<Map<String, Any>>(), "needsPermission" to "USAGE_STATS")
      }
      return@AsyncFunction try {
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val end = System.currentTimeMillis()
        val hours = (hoursBack ?: 24).coerceIn(1, 168)
        val start = end - hours * 60L * 60L * 1000L
        val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end).orEmpty()

        val totals = mutableMapOf<String, Long>()
        for (s in stats) {
          if (s.totalTimeInForeground <= 0L) continue
          totals[s.packageName] = (totals[s.packageName] ?: 0L) + s.totalTimeInForeground
        }

        val sorted = totals.entries
          .sortedByDescending { it.value }
          .take(10)
          .map { (pkg, ms) ->
            mapOf("packageName" to pkg, "minutes" to (ms / 60000.0).roundToInt())
          }
        val totalMin = (totals.values.sum() / 60000.0).roundToInt()
        mapOf("ok" to true, "totalMinutes" to totalMin, "apps" to sorted)
      } catch (err: Throwable) {
        mapOf("ok" to false, "totalMinutes" to 0, "apps" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "usage_error"))
      }
    }

    AsyncFunction("getForegroundAppFallback") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "packageName" to "")
      if (!hasAccess(context)) return@AsyncFunction mapOf("ok" to false, "needsPermission" to "USAGE_STATS")
      return@AsyncFunction try {
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val end = System.currentTimeMillis()
        val start = end - 10 * 60 * 1000L
        val recent = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end).orEmpty()
          .maxByOrNull { it.lastTimeUsed }
        mapOf("ok" to (recent != null), "packageName" to (recent?.packageName.orEmpty()), "lastTimeUsed" to (recent?.lastTimeUsed ?: 0L))
      } catch (err: Throwable) {
        mapOf("ok" to false, "packageName" to "", "reason" to (err.message ?: "fg_error"))
      }
    }

    AsyncFunction("getTodayUsageSummary") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "totalMinutes" to 0, "apps" to emptyList<Map<String, Any>>())
      if (!hasAccess(context)) return@AsyncFunction mapOf("ok" to false, "needsPermission" to "USAGE_STATS")
      return@AsyncFunction try {
        val cal = java.util.Calendar.getInstance().apply {
          set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0); set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
        }
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, cal.timeInMillis, System.currentTimeMillis()).orEmpty()
        val totals = mutableMapOf<String, Long>()
        for (s in stats) if (s.totalTimeInForeground > 0L) totals[s.packageName] = (totals[s.packageName] ?: 0L) + s.totalTimeInForeground
        val apps = totals.entries.sortedByDescending { it.value }.take(12).map { (pkg, ms) -> mapOf("packageName" to pkg, "minutes" to (ms / 60000.0).roundToInt()) }
        mapOf("ok" to true, "totalMinutes" to (totals.values.sum() / 60000.0).roundToInt(), "apps" to apps)
      } catch (err: Throwable) {
        mapOf("ok" to false, "totalMinutes" to 0, "apps" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "today_error"))
      }
    }

    AsyncFunction("getRecentApps") { limit: Int? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "apps" to emptyList<Map<String, Any>>())
      if (!hasAccess(context)) return@AsyncFunction mapOf("ok" to false, "needsPermission" to "USAGE_STATS")
      return@AsyncFunction try {
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val end = System.currentTimeMillis()
        val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, end - 24L * 3600L * 1000L, end).orEmpty()
          .filter { it.lastTimeUsed > 0L }
          .groupBy { it.packageName }
          .map { (pkg, list) -> pkg to (list.maxOfOrNull { it.lastTimeUsed } ?: 0L) }
          .sortedByDescending { it.second }
          .take((limit ?: 10).coerceIn(1, 30))
          .map { (pkg, ts) -> mapOf("packageName" to pkg, "lastTimeUsed" to ts) }
        mapOf("ok" to true, "apps" to stats)
      } catch (err: Throwable) {
        mapOf("ok" to false, "apps" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "recent_error"))
      }
    }

    AsyncFunction("getRecentLaunchEvents") { hours: Int?, limit: Int? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "events" to emptyList<Map<String, Any>>())
      if (!hasAccess(context)) return@AsyncFunction mapOf("ok" to false, "needsPermission" to "USAGE_STATS", "events" to emptyList<Map<String, Any>>())
      return@AsyncFunction try {
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val end = System.currentTimeMillis()
        val safeHours = (hours ?: 24).coerceIn(1, 168)
        val safeLimit = (limit ?: 100).coerceIn(1, 300)
        val start = end - safeHours * 3600L * 1000L
        val ue = usm.queryEvents(start, end)
        val event = android.app.usage.UsageEvents.Event()
        val raw = mutableListOf<Map<String, Any>>()
        while (ue.hasNextEvent()) {
          ue.getNextEvent(event)
          val et = event.eventType
          val isResume = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            et == android.app.usage.UsageEvents.Event.ACTIVITY_RESUMED
          } else {
            @Suppress("DEPRECATION")
            et == android.app.usage.UsageEvents.Event.MOVE_TO_FOREGROUND
          }
          if (!isResume) continue
          val pkg = event.packageName.orEmpty()
          if (pkg.isEmpty() || pkg == context.packageName) continue
          raw.add(mapOf("packageName" to pkg, "timestamp" to event.timeStamp))
        }
        val tail = if (raw.size > safeLimit) raw.takeLast(safeLimit) else raw
        mapOf("ok" to true, "events" to tail.reversed(), "count" to tail.size)
      } catch (err: Throwable) {
        mapOf("ok" to false, "events" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "events_error"))
      }
    }
  }
}
