package com.ayan.flowos.flownative.device

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Ringer mode, Do Not Disturb, Auto-Rotate, and Android 10+ Settings Panels.
 */
class FlowConnectivityModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowConnectivity")

    AsyncFunction("getRingerMode") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "mode" to "unknown", "reason" to "no_context")
      try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val mode = when (am.ringerMode) {
          AudioManager.RINGER_MODE_SILENT -> "silent"
          AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
          else -> "normal"
        }
        return@AsyncFunction mapOf("ok" to true, "mode" to mode)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "mode" to "unknown", "reason" to (err.message ?: "ringer_error"))
      }
    }

    AsyncFunction("setRingerMode") { mode: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val normalized = mode.trim().lowercase()
      val target = when (normalized) {
        "silent" -> AudioManager.RINGER_MODE_SILENT
        "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
        else -> AudioManager.RINGER_MODE_NORMAL
      }
      if (target == AudioManager.RINGER_MODE_SILENT) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!nm.isNotificationPolicyAccessGranted) {
          return@AsyncFunction mapOf("ok" to false, "needsPermission" to "NOTIFICATION_POLICY")
        }
      }
      return@AsyncFunction try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        am.ringerMode = target
        mapOf("ok" to true, "mode" to normalized)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "set_ringer_error"))
      }
    }

    AsyncFunction("setDndMode") { enabled: Boolean ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (!nm.isNotificationPolicyAccessGranted) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "NOTIFICATION_POLICY")
      }
      return@AsyncFunction try {
        val filter = if (enabled) {
          NotificationManager.INTERRUPTION_FILTER_NONE
        } else {
          NotificationManager.INTERRUPTION_FILTER_ALL
        }
        nm.setInterruptionFilter(filter)
        mapOf("ok" to true, "enabled" to enabled)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "dnd_error"))
      }
    }

    AsyncFunction("openDndSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction try {
        val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("setAutoRotate") { enabled: Boolean ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (!Settings.System.canWrite(context)) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "WRITE_SETTINGS")
      }
      return@AsyncFunction try {
        Settings.System.putInt(
          context.contentResolver,
          Settings.System.ACCELEROMETER_ROTATION,
          if (enabled) 1 else 0
        )
        mapOf("ok" to true, "enabled" to enabled)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "auto_rotate_error"))
      }
    }

    AsyncFunction("openSettingsPanel") { panel: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val key = panel.trim().lowercase()
      val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        when (key) {
          "internet" -> Settings.Panel.ACTION_INTERNET_CONNECTIVITY
          "wifi" -> Settings.Panel.ACTION_WIFI
          "volume" -> Settings.Panel.ACTION_VOLUME
          "nfc" -> Settings.Panel.ACTION_NFC
          "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
          else -> Settings.Panel.ACTION_INTERNET_CONNECTIVITY
        }
      } else {
        when (key) {
          "wifi" -> Settings.ACTION_WIFI_SETTINGS
          "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
          "volume" -> Settings.ACTION_SOUND_SETTINGS
          "nfc" -> Settings.ACTION_NFC_SETTINGS
          else -> Settings.ACTION_WIRELESS_SETTINGS
        }
      }
      return@AsyncFunction try {
        val intent = Intent(action).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }
  }
}
