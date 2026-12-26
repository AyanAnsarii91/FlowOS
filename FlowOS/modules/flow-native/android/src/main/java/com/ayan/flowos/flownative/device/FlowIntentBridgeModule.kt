package com.ayan.flowos.flownative.device

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.FileProvider
import com.ayan.flowos.flownative.accessibility.FlowAccessibilityService
import com.ayan.flowos.flownative.notifications.FlowNotificationService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Generic future-proof Android intent/broadcast escape hatch & unified special-permission inspector.
 */
class FlowIntentBridgeModule : Module() {
  private fun toShareUri(context: Context, raw: String): Uri? {
    val clean = raw.trim()
    if (clean.isEmpty()) return null
    return try {
      if (clean.startsWith("content://") || clean.startsWith("http://") || clean.startsWith("https://")) {
        Uri.parse(clean)
      } else {
        val filePath = if (clean.startsWith("file://")) Uri.parse(clean).path.orEmpty() else clean
        val file = File(filePath)
        if (!file.exists()) return null
        FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
      }
    } catch (_: Throwable) {
      null
    }
  }

  private fun applyExtras(intent: Intent, extrasJson: String?) {
    if (extrasJson.isNullOrBlank()) return
    try {
      val obj = JSONObject(extrasJson)
      val keys = obj.keys()
      while (keys.hasNext()) {
        val k = keys.next()
        when (val v = obj.opt(k)) {
          is Boolean -> intent.putExtra(k, v)
          is Int -> intent.putExtra(k, v)
          is Long -> intent.putExtra(k, v)
          is Double -> intent.putExtra(k, v)
          is String -> intent.putExtra(k, v)
          is JSONArray -> {
            val arr = Array(v.length()) { i -> v.optString(i, "") }
            intent.putExtra(k, arr)
          }
        }
      }
    } catch (_: Throwable) {}
  }

  private fun isNotificationListenerEnabled(context: Context): Boolean = try {
    val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
    flat.contains("${context.packageName}/${FlowNotificationService::class.java.name}") ||
      flat.contains("${context.packageName}/.FlowNotificationService")
  } catch (_: Throwable) { false }

  private fun hasUsageAccess(context: Context): Boolean = try {
    val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      appOps.unsafeCheckOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), context.packageName)
    } else {
      @Suppress("DEPRECATION")
      appOps.checkOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), context.packageName)
    }
    mode == android.app.AppOpsManager.MODE_ALLOWED
  } catch (_: Throwable) { false }

  override fun definition() = ModuleDefinition {
    Name("FlowIntentBridge")

    AsyncFunction("launchIntent") { opts: Map<String, Any?> ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val action = (opts["action"] as? String)?.trim().orEmpty()
        val dataUri = (opts["dataUri"] as? String)?.trim()
        val pkg = (opts["packageName"] as? String)?.trim()
        val cls = (opts["className"] as? String)?.trim()
        val mime = (opts["mimeType"] as? String)?.trim()
        val extrasJson = opts["extrasJson"] as? String
        val streamUriRaw = (opts["streamUri"] as? String)?.trim()
        @Suppress("UNCHECKED_CAST")
        val streamUrisRaw = (opts["streamUris"] as? List<*>)?.mapNotNull { it?.toString() }.orEmpty()
        @Suppress("UNCHECKED_CAST")
        val stringArraysMap = opts["stringArrays"] as? Map<String, Any?>
        val flags = (opts["flags"] as? Number)?.toInt() ?: Intent.FLAG_ACTIVITY_NEW_TASK

        val resolvedAction = when {
          action.isNotEmpty() -> action
          streamUrisRaw.size > 1 -> Intent.ACTION_SEND_MULTIPLE
          streamUrisRaw.size == 1 || !streamUriRaw.isNullOrEmpty() -> Intent.ACTION_SEND
          else -> ""
        }
        val intent = if (resolvedAction.isNotEmpty()) Intent(resolvedAction) else Intent()
        if (!dataUri.isNullOrEmpty() && !mime.isNullOrEmpty()) intent.setDataAndType(Uri.parse(dataUri), mime)
        else if (!dataUri.isNullOrEmpty()) intent.data = Uri.parse(dataUri)
        else if (!mime.isNullOrEmpty()) intent.type = mime
        if (!pkg.isNullOrEmpty() && !cls.isNullOrEmpty()) intent.component = ComponentName(pkg, cls)
        else if (!pkg.isNullOrEmpty()) intent.`package` = pkg

        // Attach typed stringArrays if passed directly
        stringArraysMap?.forEach { (k, v) ->
          val list = (v as? List<*>)?.map { it?.toString().orEmpty() } ?: return@forEach
          intent.putExtra(k, list.toTypedArray())
        }

        // Convert local file paths to content:// via FileProvider + ClipData + read grant
        val uris = ArrayList<Uri>()
        if (!streamUriRaw.isNullOrEmpty()) toShareUri(context, streamUriRaw)?.let { uris.add(it) }
        for (raw in streamUrisRaw) toShareUri(context, raw)?.let { uris.add(it) }
        if (uris.size == 1) {
          val u = uris[0]
          intent.putExtra(Intent.EXTRA_STREAM, u)
          intent.clipData = ClipData.newRawUri("flowos_media", u)
          intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } else if (uris.size > 1) {
          intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
          val clip = ClipData.newRawUri("flowos_media", uris[0])
          for (i in 1 until uris.size) clip.addItem(ClipData.Item(uris[i]))
          intent.clipData = clip
          intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        applyExtras(intent, extrasJson)
        intent.addFlags(flags or Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        mapOf("ok" to true, "sharedCount" to uris.size)
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "launch_failed"))
      }
    }

    AsyncFunction("sendBroadcast") { opts: Map<String, Any?> ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val action = (opts["action"] as? String)?.trim().orEmpty()
      if (action.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "missing_action")
      return@AsyncFunction try {
        val intent = Intent(action)
        val pkg = (opts["packageName"] as? String)?.trim()
        if (!pkg.isNullOrEmpty()) intent.`package` = pkg
        applyExtras(intent, opts["extrasJson"] as? String)
        context.sendBroadcast(intent)
        mapOf("ok" to true)
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "broadcast_failed"))
      }
    }

    AsyncFunction("queryIntentActivities") { action: String, dataUri: String? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "activities" to emptyList<Map<String, String>>())
      return@AsyncFunction try {
        val intent = Intent(action.trim()).apply {
          if (!dataUri.isNullOrBlank()) data = Uri.parse(dataUri.trim())
        }
        val list = context.packageManager.queryIntentActivities(intent, 0).map { ri ->
          mapOf(
            "packageName" to ri.activityInfo.packageName.orEmpty(),
            "className" to ri.activityInfo.name.orEmpty(),
            "label" to (ri.loadLabel(context.packageManager)?.toString().orEmpty())
          )
        }
        mapOf("ok" to true, "activities" to list)
      } catch (e: Throwable) {
        mapOf("ok" to false, "activities" to emptyList<Map<String, String>>(), "reason" to (e.message ?: "query_failed"))
      }
    }

    AsyncFunction("checkPermissionStatus") { name: String ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "granted" to false)
      val key = name.trim().uppercase()
      val granted = try {
        when (key) {
          "ACCESSIBILITY" -> FlowAccessibilityService.instance != null
          "OVERLAY" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
          "NOTIFICATION_LISTENER" -> isNotificationListenerEnabled(context)
          "USAGE_STATS" -> hasUsageAccess(context)
          "ALL_FILES" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager()
          "BATTERY_OPT" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName)
          "EXACT_ALARM" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()
          "WRITE_SETTINGS" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.System.canWrite(context)
          "DND" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).isNotificationPolicyAccessGranted
          "INSTALL_PACKAGES" -> Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()
          else -> false
        }
      } catch (_: Throwable) { false }
      return@AsyncFunction mapOf("ok" to true, "permission" to key, "granted" to granted)
    }

    AsyncFunction("openPermissionScreen") { name: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val pkgUri = Uri.parse("package:${context.packageName}")
      val key = name.trim().uppercase()
      val candidates = mutableListOf<Intent>()
      when (key) {
        "ACCESSIBILITY" -> candidates.add(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        "OVERLAY" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) candidates.add(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkgUri))
        "NOTIFICATION_LISTENER" -> candidates.add(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        "USAGE_STATS" -> candidates.add(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        "ALL_FILES" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) candidates.add(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, pkgUri))
        "BATTERY_OPT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) candidates.add(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri))
        "EXACT_ALARM" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) candidates.add(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkgUri))
        "WRITE_SETTINGS" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) candidates.add(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, pkgUri))
        "DND" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) candidates.add(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
        "INSTALL_PACKAGES" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) candidates.add(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkgUri))
        "AUTO_START" -> {
          candidates.add(Intent().setComponent(ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity")))
          candidates.add(Intent().setComponent(ComponentName("com.oplus.safecenter", "com.oplus.safecenter.startupapp.StartupAppListActivity")))
          candidates.add(Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")))
        }
      }
      candidates.add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri))
      for (i in candidates) {
        try {
          i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(i)
          return@AsyncFunction true
        } catch (_: Throwable) {}
      }
      return@AsyncFunction false
    }
  }
}
