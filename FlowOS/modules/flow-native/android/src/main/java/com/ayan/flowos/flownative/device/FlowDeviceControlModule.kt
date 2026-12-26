package com.ayan.flowos.flownative.device

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.telecom.TelecomManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Telecom, audio routing, DND, OEM background survival (ColorOS/Realme/Xiaomi/Vivo/OnePlus/Samsung),
 * and sideload special-permission helpers.
 */
class FlowDeviceControlModule : Module() {
  private fun hasPerm(context: Context, perm: String): Boolean =
    ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED

  private fun startSafe(context: Context, intent: Intent): Boolean = try {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (intent.resolveActivity(context.packageManager) != null) {
      context.startActivity(intent)
      true
    } else false
  } catch (_: Throwable) {
    false
  }

  private fun openAppDetailsInternal(context: Context): Boolean = try {
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    context.startActivity(intent)
    true
  } catch (_: Throwable) {
    false
  }

  override fun definition() = ModuleDefinition {
    Name("FlowDeviceControl")

    @SuppressLint("MissingPermission")
    AsyncFunction("answerCall") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_26")
      if (!hasPerm(context, Manifest.permission.ANSWER_PHONE_CALLS)) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "ANSWER_PHONE_CALLS")
      }
      return@AsyncFunction try {
        val tm = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
        tm.acceptRingingCall()
        mapOf("ok" to true)
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "answer_failed"))
      }
    }

    @SuppressLint("MissingPermission")
    AsyncFunction("endCall") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_28")
      if (!hasPerm(context, Manifest.permission.ANSWER_PHONE_CALLS)) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "ANSWER_PHONE_CALLS")
      }
      return@AsyncFunction try {
        val tm = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
        @Suppress("DEPRECATION")
        val ok = tm.endCall()
        mapOf("ok" to ok)
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "end_call_failed"))
      }
    }

    AsyncFunction("makeDirectCall") { number: String ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val clean = number.trim()
      if (clean.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_number")
      val granted = hasPerm(context, Manifest.permission.CALL_PHONE)
      return@AsyncFunction try {
        val action = if (granted) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val intent = Intent(action, Uri.parse("tel:$clean")).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
        mapOf("ok" to true, "mode" to if (granted) "call" else "dial")
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "call_failed"))
      }
    }

    AsyncFunction("setSpeakerphone") { enabled: Boolean ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      return@AsyncFunction try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        @Suppress("DEPRECATION")
        am.isSpeakerphoneOn = enabled
        mapOf("ok" to true, "enabled" to enabled)
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "speaker_failed"))
      }
    }

    AsyncFunction("setRingerMode") { mode: String ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !nm.isNotificationPolicyAccessGranted) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "DND")
      }
      return@AsyncFunction try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val target = when (mode.trim().lowercase()) {
          "silent" -> AudioManager.RINGER_MODE_SILENT
          "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
          else -> AudioManager.RINGER_MODE_NORMAL
        }
        am.ringerMode = target
        mapOf("ok" to true, "mode" to mode.trim().lowercase())
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "ringer_failed"))
      }
    }

    AsyncFunction("setDndEnabled") { enabled: Boolean ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_23")
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (!nm.isNotificationPolicyAccessGranted) return@AsyncFunction mapOf("ok" to false, "needsPermission" to "DND")
      return@AsyncFunction try {
        nm.setInterruptionFilter(
          if (enabled) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL
        )
        mapOf("ok" to true, "enabled" to enabled)
      } catch (e: Throwable) {
        mapOf("ok" to false, "reason" to (e.message ?: "dnd_failed"))
      }
    }

    AsyncFunction("openAutoStartSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val candidates = listOf(
        ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
        ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
        ComponentName("com.oplus.safecenter", "com.oplus.safecenter.startupapp.StartupAppListActivity"),
        ComponentName("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
        ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
        ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
        ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"),
        ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity")
      )
      for (cn in candidates) {
        if (startSafe(context, Intent().setComponent(cn))) return@AsyncFunction true
      }
      return@AsyncFunction openAppDetailsInternal(context)
    }

    AsyncFunction("openAppDetails") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction openAppDetailsInternal(context)
    }

    AsyncFunction("openSpecialPermissionSettings") { type: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val pkgUri = Uri.parse("package:${context.packageName}")
      val intent = when (type.trim().uppercase()) {
        "ALL_FILES" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, pkgUri) else null
        "INSTALL_PACKAGES" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkgUri) else null
        "WRITE_SETTINGS" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, pkgUri) else null
        "DND" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS) else null
        "OVERLAY" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkgUri) else null
        "EXACT_ALARM" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkgUri) else null
        "USAGE_STATS" -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
        "NOTIFICATION_LISTENER" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        "ACCESSIBILITY" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        "BATTERY_OPT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri) else null
        else -> null
      }
      return@AsyncFunction (intent != null && startSafe(context, intent)) || openAppDetailsInternal(context)
    }

    AsyncFunction("hasAllFilesAccess") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager() else true
    }

    AsyncFunction("canRequestPackageInstalls") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.packageManager.canRequestPackageInstalls() else true
    }
  }
}
