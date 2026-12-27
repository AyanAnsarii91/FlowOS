package com.ayan.flowos.flownative.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android 12-14+ safe Bluetooth audio routing using setCommunicationDevice()
 * with BLUETOOTH_CONNECT permission guards and accurate headset detection
 * (fixes ColorOS/Realme 12x false `sco_fallback` reports).
 */
class FlowBluetoothScoModule : Module() {
  private fun hasConnectPermission(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    return ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.BLUETOOTH_CONNECT
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun findConnectedBtOutput(am: AudioManager): AudioDeviceInfo? {
    val outputs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
    val preferred = intArrayOf(
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
      AudioDeviceInfo.TYPE_BLE_HEADSET,
      AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
      AudioDeviceInfo.TYPE_BLE_SPEAKER
    )
    for (t in preferred) {
      val hit = outputs.firstOrNull { it.type == t }
      if (hit != null) return hit
    }
    return null
  }

  override fun definition() = ModuleDefinition {
    Name("FlowBluetoothSco")

    AsyncFunction("isBluetoothHeadsetConnected") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return@AsyncFunction false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !hasConnectPermission(context)) {
          return@AsyncFunction false
        }
        return@AsyncFunction findConnectedBtOutput(am) != null
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("getBluetoothAudioStatus") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction mapOf("connected" to false, "reason" to "no_context")
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
          ?: return@AsyncFunction mapOf("connected" to false, "reason" to "no_audio_manager")
        val hasPerm = hasConnectPermission(context)
        if (!hasPerm) return@AsyncFunction mapOf("connected" to false, "hasPermission" to false, "reason" to "permission_denied")
        val bt = findConnectedBtOutput(am)
        val commDev = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) am.communicationDevice else null
        @Suppress("DEPRECATION")
        val scoOn = am.isBluetoothScoOn
        return@AsyncFunction mapOf(
          "connected" to (bt != null),
          "hasPermission" to true,
          "deviceName" to (bt?.productName?.toString().orEmpty()),
          "deviceType" to (bt?.type ?: -1),
          "commActive" to (commDev != null && (commDev.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || commDev.type == AudioDeviceInfo.TYPE_BLE_HEADSET)),
          "scoOn" to scoOn
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("connected" to false, "reason" to (err.message ?: "status_error"))
      }
    }

    AsyncFunction("startBluetoothSco") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        if (!hasConnectPermission(context)) return@AsyncFunction false
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
          ?: return@AsyncFunction false

        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          val devices = audioManager.availableCommunicationDevices
          val btDevice = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
            ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLE_HEADSET }
            ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP }
          if (btDevice != null) {
            val ok = audioManager.setCommunicationDevice(btDevice)
            if (ok) return@AsyncFunction true
          }
          // ColorOS occasionally keeps SCO off availableCommunicationDevices until BT profile wakes
          val fallbackBt = findConnectedBtOutput(audioManager)
          if (fallbackBt != null) {
            @Suppress("DEPRECATION")
            audioManager.startBluetoothSco()
            @Suppress("DEPRECATION")
            audioManager.isBluetoothScoOn = true
            return@AsyncFunction true
          }
          return@AsyncFunction false
        }

        // Legacy fallback strictly for Android < 12 (API < 31)
        @Suppress("DEPRECATION")
        audioManager.startBluetoothSco()
        @Suppress("DEPRECATION")
        audioManager.isBluetoothScoOn = true
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("stopBluetoothSco") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction null
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
          ?: return@AsyncFunction null

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          try { audioManager.clearCommunicationDevice() } catch (_: Throwable) {}
        }
        try {
          @Suppress("DEPRECATION")
          if (audioManager.isBluetoothScoOn) {
            @Suppress("DEPRECATION")
            audioManager.stopBluetoothSco()
            @Suppress("DEPRECATION")
            audioManager.isBluetoothScoOn = false
          }
        } catch (_: Throwable) {}
        audioManager.mode = AudioManager.MODE_NORMAL
      } catch (_: Throwable) {
        // Safe cleanup — never throw on teardown
      }
      null
    }
  }
}
