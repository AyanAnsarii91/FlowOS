package com.ayan.flowos.flownative.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Current GPS coordinates and Google Maps navigation intents.
 * Uses Name("FlowLocationNav") to avoid colliding with device/FlowLocationModule.kt ("FlowLocation").
 */
class FlowLocationModule : Module() {
  @SuppressLint("MissingPermission")
  override fun definition() = ModuleDefinition {
    Name("FlowLocationNav")

    AsyncFunction("getCurrentLocation") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
      val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
      if (!hasFine && !hasCoarse) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "LOCATION")
      }
      return@AsyncFunction try {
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
        if (best == null) mapOf("ok" to false, "reason" to "location_unavailable")
        else mapOf("ok" to true, "lat" to best.latitude, "lng" to best.longitude, "accuracy" to best.accuracy.toDouble())
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "location_error"))
      }
    }

    AsyncFunction("openMaps") { query: String, mode: String? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val clean = query.trim()
      if (clean.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_query")
      val encoded = Uri.encode(clean)
      val navMode = mode?.trim()?.lowercase().orEmpty()
      val mapsUri = if (navMode == "navigate" || navMode == "d" || navMode == "drive" || navMode == "walk" || navMode == "w") {
        val m = if (navMode == "walk" || navMode == "w") "w" else "d"
        Uri.parse("google.navigation:q=$encoded&mode=$m")
      } else {
        Uri.parse("geo:0,0?q=$encoded")
      }
      return@AsyncFunction try {
        val mapsIntent = Intent(Intent.ACTION_VIEW, mapsUri).apply {
          setPackage("com.google.android.apps.maps")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(mapsIntent)
        mapOf("ok" to true, "query" to clean, "app" to "google_maps")
      } catch (_: Throwable) {
        try {
          val web = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/search/?api=1&query=$encoded")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(web)
          mapOf("ok" to true, "query" to clean, "app" to "browser")
        } catch (err: Throwable) {
          mapOf("ok" to false, "reason" to (err.message ?: "maps_failed"))
        }
      }
    }
  }
}
