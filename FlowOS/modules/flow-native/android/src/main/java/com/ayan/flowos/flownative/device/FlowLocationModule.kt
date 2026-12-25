package com.ayan.flowos.flownative.device

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * One-shot last-known location lookup via Android LocationManager.
 */
class FlowLocationModule : Module() {
  @SuppressLint("MissingPermission")
  override fun definition() = ModuleDefinition {
    Name("FlowLocation")

    AsyncFunction("getLastKnownLocation") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
      val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
      if (!hasFine && !hasCoarse) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "LOCATION")
      }
      try {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = buildList {
          if (hasFine) add(LocationManager.GPS_PROVIDER)
          add(LocationManager.NETWORK_PROVIDER)
          add(LocationManager.PASSIVE_PROVIDER)
        }
        var best: Location? = null
        for (p in providers) {
          val loc = try { lm.getLastKnownLocation(p) } catch (_: Throwable) { null } ?: continue
          if (best == null || loc.time > best.time) best = loc
        }
        if (best == null) {
          return@AsyncFunction mapOf("ok" to false, "reason" to "location_unavailable")
        }
        return@AsyncFunction mapOf(
          "ok" to true,
          "latitude" to best.latitude,
          "longitude" to best.longitude,
          "accuracy" to best.accuracy.toDouble(),
          "provider" to (best.provider ?: "unknown"),
          "timestamp" to best.time
        )
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "location_error"))
      }
    }
  }
}
