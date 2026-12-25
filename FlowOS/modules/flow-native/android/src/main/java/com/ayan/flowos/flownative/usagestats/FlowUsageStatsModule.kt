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
  }
}
