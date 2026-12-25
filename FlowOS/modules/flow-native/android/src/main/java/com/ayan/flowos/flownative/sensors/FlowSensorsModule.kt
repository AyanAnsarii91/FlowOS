package com.ayan.flowos.flownative.sensors

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.sqrt

/**
 * Lightweight hardware sensor watcher: face-down, proximity, and shake events.
 */
class FlowSensorsModule : Module(), SensorEventListener {
  private var sensorManager: SensorManager? = null
  private var accelSensor: Sensor? = null
  private var proxSensor: Sensor? = null
  private var watching = false
  private var lastFaceDown: Boolean? = null
  private var lastNear: Boolean? = null
  private var lastShakeTs = 0L

  override fun definition() = ModuleDefinition {
    Name("FlowSensors")
    Events("onFaceDownChanged", "onProximityChanged", "onShake")

    AsyncFunction("startSensorWatch") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (watching) return@AsyncFunction mapOf("ok" to true, "alreadyWatching" to true)
      return@AsyncFunction try {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        sensorManager = sm
        accelSensor = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        proxSensor = sm.getDefaultSensor(Sensor.TYPE_PROXIMITY)
        accelSensor?.let { sm.registerListener(this@FlowSensorsModule, it, SensorManager.SENSOR_DELAY_NORMAL) }
        proxSensor?.let { sm.registerListener(this@FlowSensorsModule, it, SensorManager.SENSOR_DELAY_NORMAL) }
        watching = true
        mapOf(
          "ok" to true,
          "hasAccelerometer" to (accelSensor != null),
          "hasProximity" to (proxSensor != null)
        )
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "sensor_start_error"))
      }
    }

    AsyncFunction("stopSensorWatch") {
      stopInternal()
      mapOf("ok" to true)
    }

    OnDestroy { stopInternal() }
  }

  override fun onSensorChanged(event: SensorEvent?) {
    event ?: return
    when (event.sensor.type) {
      Sensor.TYPE_ACCELEROMETER -> {
        val x = event.values.getOrNull(0) ?: 0f
        val y = event.values.getOrNull(1) ?: 0f
        val z = event.values.getOrNull(2) ?: 0f
        val isFaceDown = z < -8.0f
        if (lastFaceDown != isFaceDown) {
          lastFaceDown = isFaceDown
          sendEvent("onFaceDownChanged", mapOf("isFaceDown" to isFaceDown))
        }
        val mag = sqrt((x * x + y * y + z * z).toDouble()) - SensorManager.GRAVITY_EARTH
        val now = System.currentTimeMillis()
        if (mag > 12.0 && now - lastShakeTs >= 1500L) {
          lastShakeTs = now
          sendEvent("onShake", mapOf("ts" to now))
        }
      }
      Sensor.TYPE_PROXIMITY -> {
        val distance = event.values.getOrNull(0) ?: return
        val maxRange = proxSensor?.maximumRange ?: 5f
        val isNear = distance < maxRange
        if (lastNear != isNear) {
          lastNear = isNear
          sendEvent("onProximityChanged", mapOf("isNear" to isNear))
        }
      }
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  private fun stopInternal() {
    if (!watching) return
    try { sensorManager?.unregisterListener(this) } catch (_: Throwable) {}
    watching = false
    lastFaceDown = null
    lastNear = null
  }
}
