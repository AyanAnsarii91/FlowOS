package com.ayan.flowos.flownative.overlay

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo module bridge for FlowOverlayService (status pill + non-touchable highlight ring).
 */
class FlowOverlayModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowOverlay")

    Events("onOverlayStopPressed")

    OnCreate {
      FlowOverlayService.onStopPressed = {
        try {
          sendEvent("onOverlayStopPressed", mapOf("timestamp" to System.currentTimeMillis()))
        } catch (_: Throwable) {
          // Safe ignore if JS bridge is detached
        }
      }
    }

    OnDestroy {
      FlowOverlayService.destroy()
      FlowAnnotationOverlay.clearAnnotations()
    }

    AsyncFunction("canDrawOverlays") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Settings.canDrawOverlays(context)
      } else {
        true
      }
    }

    AsyncFunction("openOverlaySettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction try {
        val intent = Intent(
          Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
          Uri.parse("package:${context.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("showStatusPill") { text: String? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowOverlayService.showStatusPill(context, text ?: "FlowOS Active")
    }

    AsyncFunction("hideOverlay") {
      FlowOverlayService.hideOverlay()
      null
    }

    AsyncFunction("showHighlight") { x: Double, y: Double, radiusPx: Int?, label: String?, normalized: Boolean? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowOverlayService.showHighlight(
        context = context,
        x = x,
        y = y,
        radiusPx = radiusPx ?: 64,
        label = label,
        normalized = normalized ?: true
      )
    }

    AsyncFunction("clearHighlight") {
      FlowOverlayService.clearHighlight()
      null
    }

    AsyncFunction("showMascot") { x: Double?, y: Double?, sizeDp: Int?, state: String?, normalized: Boolean? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowOverlayService.showMascot(
        context = context,
        x = x ?: 0.85,
        y = y ?: 0.72,
        sizeDp = sizeDp ?: 56,
        state = state ?: "idle",
        normalized = normalized ?: true
      )
    }

    AsyncFunction("moveMascotTo") { x: Double, y: Double, durationMs: Long?, tapPulse: Boolean?, normalized: Boolean? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowOverlayService.moveMascotTo(
        context = context,
        x = x,
        y = y,
        durationMs = durationMs ?: 450L,
        tapPulse = tapPulse ?: true,
        normalized = normalized ?: true
      )
    }

    AsyncFunction("hideMascot") {
      FlowOverlayService.hideMascot()
      null
    }

    AsyncFunction("showAnnotations") { jsonArray: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowAnnotationOverlay.showAnnotations(context, jsonArray)
    }

    AsyncFunction("animatePointer") { fromX: Double, fromY: Double, toX: Double, toY: Double, durationMs: Long?, showTapRipple: Boolean?, normalized: Boolean? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowAnnotationOverlay.animatePointer(
        context, fromX, fromY, toX, toY, durationMs ?: 480L, showTapRipple ?: true, normalized ?: true
      )
    }

    AsyncFunction("showActionPauseBanner") { text: String, countdownMs: Long? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowAnnotationOverlay.showActionPauseBanner(context, text, countdownMs ?: 4000L)
    }

    AsyncFunction("clearAnnotations") {
      FlowAnnotationOverlay.clearAnnotations()
      null
    }
  }
}
