package com.ayan.flowos.flownative.context

import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Proactive OS context signals: screen unlock, network changes, and earbuds/Bluetooth audio events.
 */
class FlowContextModule : Module() {
  private var receiver: BroadcastReceiver? = null
  private var networkCallback: ConnectivityManager.NetworkCallback? = null
  private var watchContext: Context? = null

  private fun safeEmit(name: String, payload: Map<String, Any?>) {
    try { sendEvent(name, payload) } catch (_: Throwable) {}
  }

  private fun readNetworkState(context: Context): Map<String, Any> {
    return try {
      val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val caps = cm.getNetworkCapabilities(cm.activeNetwork)
      if (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
        mapOf("isOnline" to false, "type" to "none")
      } else {
        val type = when {
          caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
          caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
          else -> "other"
        }
        mapOf("isOnline" to true, "type" to type)
      }
    } catch (_: Throwable) {
      mapOf("isOnline" to false, "type" to "none")
    }
  }

  private fun startWatch(context: Context) {
    if (receiver != null) return
    val appCtx = context.applicationContext
    watchContext = appCtx

    val br = object : BroadcastReceiver() {
      override fun onReceive(c: Context?, intent: Intent?) {
        val action = intent?.action ?: return
        val now = System.currentTimeMillis()
        when (action) {
          Intent.ACTION_USER_PRESENT -> safeEmit("onUserUnlock", mapOf("ts" to now))
          AudioManager.ACTION_AUDIO_BECOMING_NOISY ->
            safeEmit("onAudioDeviceChange", mapOf("connected" to false, "reason" to "noisy"))
          BluetoothDevice.ACTION_ACL_CONNECTED, BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
            val dev: BluetoothDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
            } else {
              @Suppress("DEPRECATION") intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
            }
            val name = try { dev?.name.orEmpty() } catch (_: SecurityException) { "" }
            val conn = action == BluetoothDevice.ACTION_ACL_CONNECTED
            safeEmit("onAudioDeviceChange", mapOf("connected" to conn, "reason" to if (conn) "connected" else "disconnected", "deviceName" to name))
          }
        }
      }
    }
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_USER_PRESENT)
      addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
      addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) appCtx.registerReceiver(br, filter, Context.RECEIVER_EXPORTED)
      else appCtx.registerReceiver(br, filter)
      receiver = br
    } catch (_: Throwable) {}

    try {
      val cm = appCtx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val cb = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) { safeEmit("onNetworkChange", readNetworkState(appCtx)) }
        override fun onLost(network: Network) { safeEmit("onNetworkChange", readNetworkState(appCtx)) }
        override fun onCapabilitiesChanged(network: Network, nc: NetworkCapabilities) { safeEmit("onNetworkChange", readNetworkState(appCtx)) }
      }
      cm.registerDefaultNetworkCallback(cb)
      networkCallback = cb
    } catch (_: Throwable) {}
  }

  private fun stopWatch() {
    val ctx = watchContext
    receiver?.let { try { ctx?.unregisterReceiver(it) } catch (_: Throwable) {} }
    networkCallback?.let {
      try { (ctx?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)?.unregisterNetworkCallback(it) } catch (_: Throwable) {}
    }
    receiver = null
    networkCallback = null
    watchContext = null
  }

  override fun definition() = ModuleDefinition {
    Name("FlowContext")
    Events("onUserUnlock", "onNetworkChange", "onAudioDeviceChange")

    OnDestroy { stopWatch() }

    AsyncFunction("startContextWatch") {
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false)
      startWatch(ctx)
      return@AsyncFunction mapOf("ok" to true)
    }
    AsyncFunction("stopContextWatch") {
      stopWatch()
      return@AsyncFunction mapOf("ok" to true)
    }
    AsyncFunction("getCurrentNetworkState") {
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("isOnline" to false, "type" to "none")
      return@AsyncFunction readNetworkState(ctx)
    }
  }
}
