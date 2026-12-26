package com.ayan.flowos.flownative.screenstream

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo module bridge for MediaProjection low-FPS screen streaming.
 */
class FlowScreenStreamModule : Module() {
  private var pendingIntervalMs: Long = 1000L
  private var pendingQuality: Int = 55
  private var pendingMaxWidth: Int = 720

  private fun safeEmit(name: String, payload: Map<String, Any?>) {
    try {
      sendEvent(name, payload)
    } catch (_: Throwable) {
      // Safe ignore if JS bridge is detached
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowScreenStream")

    Events("onScreenFrame", "onScreenStreamState")

    OnCreate {
      FlowScreenStreamService.frameCallback = { b64, w, h, ts, isBlankOrBlack ->
        safeEmit(
          "onScreenFrame",
          mapOf("base64" to b64, "width" to w, "height" to h, "timestamp" to ts, "isBlankOrBlack" to isBlankOrBlack)
        )
      }
      FlowScreenStreamService.stateCallback = { active, reason ->
        val payload = mutableMapOf<String, Any?>("active" to active)
        if (!reason.isNullOrEmpty()) payload["reason"] = reason
        safeEmit("onScreenStreamState", payload)
      }
    }

    OnDestroy {
      FlowScreenStreamService.frameCallback = null
      FlowScreenStreamService.stateCallback = null
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_CODE_CAPTURE) return@OnActivityResult
      val context = appContext.reactContext ?: return@OnActivityResult
      if (payload.resultCode != Activity.RESULT_OK || payload.data == null) {
        safeEmit("onScreenStreamState", mapOf("active" to false, "reason" to "permission_denied"))
        return@OnActivityResult
      }
      try {
        val svcIntent = Intent(context, FlowScreenStreamService::class.java).apply {
          putExtra(FlowScreenStreamService.EXTRA_RESULT_CODE, payload.resultCode)
          putExtra(FlowScreenStreamService.EXTRA_DATA, payload.data)
          putExtra(FlowScreenStreamService.EXTRA_INTERVAL_MS, pendingIntervalMs)
          putExtra(FlowScreenStreamService.EXTRA_QUALITY, pendingQuality)
          putExtra(FlowScreenStreamService.EXTRA_MAX_WIDTH, pendingMaxWidth)
        }
        ContextCompat.startForegroundService(context, svcIntent)
      } catch (err: Throwable) {
        safeEmit("onScreenStreamState", mapOf("active" to false, "reason" to (err.message ?: "service_start_failed")))
      }
    }

    AsyncFunction("startScreenStream") { intervalMs: Long?, quality: Int?, maxWidth: Int? ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_activity")
      pendingIntervalMs = (intervalMs ?: 1000L).coerceIn(500L, 5000L)
      pendingQuality = (quality ?: 55).coerceIn(20, 90)
      pendingMaxWidth = (maxWidth ?: 720).coerceIn(240, 1440)
      return@AsyncFunction try {
        val mpm = activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        activity.startActivityForResult(mpm.createScreenCaptureIntent(), REQUEST_CODE_CAPTURE)
        mapOf("ok" to true, "requested" to true)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "capture_intent_failed"))
      }
    }

    AsyncFunction("stopScreenStream") {
      val context = appContext.reactContext
      if (context != null) {
        try {
          context.stopService(Intent(context, FlowScreenStreamService::class.java))
        } catch (_: Throwable) {
          // Safe ignore
        }
      }
      safeEmit("onScreenStreamState", mapOf("active" to false))
      return@AsyncFunction mapOf("ok" to true)
    }

    AsyncFunction("isStreaming") {
      return@AsyncFunction mapOf("ok" to true, "streaming" to FlowScreenStreamService.isStreaming, "paused" to FlowScreenStreamService.isPaused)
    }

    AsyncFunction("pauseScreenStream") {
      FlowScreenStreamService.isPaused = true
      return@AsyncFunction mapOf("ok" to true, "paused" to true)
    }

    AsyncFunction("resumeScreenStream") {
      FlowScreenStreamService.isPaused = false
      FlowScreenStreamService.lastLumaHash = 0L
      return@AsyncFunction mapOf("ok" to true, "paused" to false)
    }
  }

  companion object {
    private const val REQUEST_CODE_CAPTURE = 9042
  }
}
