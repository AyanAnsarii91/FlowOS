package com.ayan.flowos.flownative.triggers

import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Proactive hardware/battery and headset/Bluetooth event listener module.
 */
class FlowTriggerModule : Module() {
  private var triggerReceiver: BroadcastReceiver? = null
  private var registeredContext: Context? = null

  private fun safeEmit(eventName: String, payload: Map<String, Any?>) {
    try {
      sendEvent(eventName, payload)
    } catch (_: Throwable) {
      // Safe ignore if JS bridge is detached
    }
  }

  private fun registerReceivers(context: Context) {
    if (triggerReceiver != null) return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context?, intent: Intent?) {
        val action = intent?.action ?: return
        val now = System.currentTimeMillis()
        when (action) {
          Intent.ACTION_POWER_CONNECTED ->
            safeEmit("onPowerEvent", mapOf("type" to "power_connected", "timestamp" to now))
          Intent.ACTION_POWER_DISCONNECTED ->
            safeEmit("onPowerEvent", mapOf("type" to "power_disconnected", "timestamp" to now))
          Intent.ACTION_BATTERY_LOW ->
            safeEmit("onPowerEvent", mapOf("type" to "battery_low", "timestamp" to now))
          Intent.ACTION_HEADSET_PLUG -> {
            val state = intent.getIntExtra("state", -1)
            val name = intent.getStringExtra("name").orEmpty()
            safeEmit(
              "onHeadsetEvent",
              mapOf("type" to "wired_headset", "deviceName" to name, "connected" to (state == 1), "timestamp" to now)
            )
          }
          BluetoothDevice.ACTION_ACL_CONNECTED,
          BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
            val device: BluetoothDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
            } else {
              @Suppress("DEPRECATION")
              intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
            }
            val deviceName = try { device?.name.orEmpty() } catch (_: SecurityException) { "" }
            val connected = action == BluetoothDevice.ACTION_ACL_CONNECTED
            safeEmit(
              "onHeadsetEvent",
              mapOf("type" to "bluetooth_acl", "deviceName" to deviceName, "connected" to connected, "timestamp" to now)
            )
          }
        }
      }
    }

    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_POWER_CONNECTED)
      addAction(Intent.ACTION_POWER_DISCONNECTED)
      addAction(Intent.ACTION_BATTERY_LOW)
      addAction(Intent.ACTION_HEADSET_PLUG)
      addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
      addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
    }

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
      } else {
        context.registerReceiver(receiver, filter)
      }
      triggerReceiver = receiver
      registeredContext = context
    } catch (_: Throwable) {
      triggerReceiver = null
      registeredContext = null
    }
  }

  private fun unregisterReceivers() {
    val receiver = triggerReceiver ?: return
    try {
      registeredContext?.unregisterReceiver(receiver)
    } catch (_: Throwable) {
      // Safe ignore if already unregistered
    }
    triggerReceiver = null
    registeredContext = null
  }

  override fun definition() = ModuleDefinition {
    Name("FlowTriggers")

    Events("onPowerEvent", "onHeadsetEvent")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { registerReceivers(it) }
    }

    OnDestroy {
      unregisterReceivers()
    }
  }
}
