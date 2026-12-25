package com.ayan.flowos.flownative.device
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * Modular Android device utilities: AudioManager volume, Settings.System brightness,
 * and BatteryManager status — kept cleanly separate from Accessibility & Voice modules.
 */
class FlowDeviceUtilsModule : Module() {
  private fun resolveStream(stream: String?): Int = when (stream?.trim()?.lowercase()) {
    "ring", "ringer" -> AudioManager.STREAM_RING
    "alarm" -> AudioManager.STREAM_ALARM
    "notification", "notif" -> AudioManager.STREAM_NOTIFICATION
    "call", "voice_call" -> AudioManager.STREAM_VOICE_CALL
    else -> AudioManager.STREAM_MUSIC
  }

  override fun definition() = ModuleDefinition {
    Name("FlowDeviceUtils")

    AsyncFunction("getVolume") { stream: String? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "percent" to 0)
      try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val s = resolveStream(stream)
        val max = am.getStreamMaxVolume(s).coerceAtLeast(1)
        val cur = am.getStreamVolume(s)
        val pct = ((cur.toFloat() / max.toFloat()) * 100f).roundToInt().coerceIn(0, 100)
        return@AsyncFunction mapOf(
          "ok" to true,
          "percent" to pct,
          "current" to cur,
          "max" to max,
          "stream" to (stream?.lowercase() ?: "music")
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "percent" to 0, "reason" to (err.message ?: "volume_error"))
      }
    }

    AsyncFunction("setVolume") { percent: Int, stream: String? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val s = resolveStream(stream)
        val clamped = percent.coerceIn(0, 100)
        val max = am.getStreamMaxVolume(s).coerceAtLeast(1)
        val target = ((clamped / 100f) * max).roundToInt().coerceIn(0, max)
        am.setStreamVolume(s, target, 0)
        return@AsyncFunction mapOf(
          "ok" to true,
          "percent" to clamped,
          "stream" to (stream?.lowercase() ?: "music")
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "set_volume_error"))
      }
    }

    AsyncFunction("getBrightness") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "percent" to 0)
      try {
        val raw = Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
        val pct = ((raw.toFloat() / 255f) * 100f).roundToInt().coerceIn(0, 100)
        return@AsyncFunction mapOf("ok" to true, "percent" to pct, "raw" to raw)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "percent" to 0, "reason" to (err.message ?: "brightness_error"))
      }
    }

    AsyncFunction("setBrightness") { percent: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      if (!Settings.System.canWrite(context)) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "WRITE_SETTINGS")
      }
      try {
        val clamped = percent.coerceIn(0, 100)
        val raw = ((clamped / 100f) * 255f).roundToInt().coerceIn(0, 255)
        Settings.System.putInt(
          context.contentResolver,
          Settings.System.SCREEN_BRIGHTNESS_MODE,
          Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
        )
        Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, raw)
        return@AsyncFunction mapOf("ok" to true, "percent" to clamped, "raw" to raw)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "set_brightness_error"))
      }
    }

    AsyncFunction("openWriteSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      try {
        val intent = Intent(
          Settings.ACTION_MANAGE_WRITE_SETTINGS,
          Uri.parse("package:${context.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("getBatteryInfo") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "level" to -1, "isCharging" to false)
      try {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val levelRaw = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val level = if (levelRaw >= 0 && scale > 0) ((levelRaw * 100f) / scale).roundToInt().coerceIn(0, 100) else -1
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val plugged = intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val chargingType = when (plugged) {
          BatteryManager.BATTERY_PLUGGED_AC -> "ac"
          BatteryManager.BATTERY_PLUGGED_USB -> "usb"
          BatteryManager.BATTERY_PLUGGED_WIRELESS -> "wireless"
          else -> "none"
        }
        return@AsyncFunction mapOf(
          "ok" to true,
          "level" to level,
          "isCharging" to isCharging,
          "chargingType" to chargingType
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "level" to -1, "isCharging" to false, "reason" to (err.message ?: "battery_error"))
      }
    }
  }
}
