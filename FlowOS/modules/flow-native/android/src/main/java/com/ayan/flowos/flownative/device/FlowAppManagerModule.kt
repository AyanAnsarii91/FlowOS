package com.ayan.flowos.flownative.device

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Environment
import android.os.StatFs
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Installed apps listing, app info launcher, and internal storage stats.
 */
class FlowAppManagerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowAppManager")

    AsyncFunction("getInstalledApps") { includeSystem: Boolean? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "apps" to emptyList<Map<String, Any>>(), "reason" to "no_context")
      try {
        val pm = context.packageManager
        val showSys = includeSystem ?: false
        val installed = pm.getInstalledApplications(0)
        val apps = installed.mapNotNull { info ->
          val isSystem = (info.flags and ApplicationInfo.FLAG_SYSTEM) != 0
          if (!showSys && isSystem) return@mapNotNull null
          val label = try {
            pm.getApplicationLabel(info)?.toString().orEmpty()
          } catch (_: Throwable) {
            info.packageName
          }
          mapOf(
            "packageName" to info.packageName,
            "label" to label,
            "isSystem" to isSystem
          )
        }.sortedBy { (it["label"] as String).lowercase() }
        return@AsyncFunction mapOf("ok" to true, "apps" to apps)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "apps" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "apps_error"))
      }
    }

    AsyncFunction("openAppInfo") { packageName: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val clean = packageName.trim()
      if (clean.isEmpty()) return@AsyncFunction false
      try {
        val intent = Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:$clean")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("getStorageInfo") {
      try {
        val stat = StatFs(Environment.getDataDirectory().path)
        val total = stat.totalBytes
        val free = stat.availableBytes
        val used = (total - free).coerceAtLeast(0L)
        return@AsyncFunction mapOf(
          "ok" to true,
          "totalBytes" to total,
          "freeBytes" to free,
          "usedBytes" to used
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "totalBytes" to 0L, "freeBytes" to 0L, "usedBytes" to 0L, "reason" to (err.message ?: "storage_error"))
      }
    }
  }
}
