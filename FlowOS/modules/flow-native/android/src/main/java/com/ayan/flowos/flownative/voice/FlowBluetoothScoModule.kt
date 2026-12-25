package com.ayan.flowos.flownative.voice
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlowBluetoothScoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowBluetoothSco")

    AsyncFunction("startBluetoothSco") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
          ?: return@AsyncFunction false

        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          val devices = audioManager.availableCommunicationDevices
          val btDevice = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
            ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLE_HEADSET }
          if (btDevice != null) {
            return@AsyncFunction audioManager.setCommunicationDevice(btDevice)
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
          audioManager.clearCommunicationDevice()
        } else {
          @Suppress("DEPRECATION")
          audioManager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          audioManager.isBluetoothScoOn = false
        }
        audioManager.mode = AudioManager.MODE_NORMAL
      } catch (_: Throwable) {
        // Safe cleanup — never throw on teardown
      }
      null
    }
  }
}
