package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.view.Display
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

/**
 * Live screen snapshot helper for vision fallback and PalmShare screenshot grab
 * (API 30+ AccessibilityService.takeScreenshot).
 */
class FlowScreenshotHelper : Module() {
  private fun singleSettle(promise: Promise): (Map<String, Any?>) -> Unit {
    val settled = AtomicBoolean(false)
    return { result ->
      if (settled.compareAndSet(false, true)) {
        try { promise.resolve(result) } catch (_: Throwable) {}
      }
    }
  }

  private fun captureScaledBitmap(
    defaultQuality: Int,
    defaultMaxWidth: Int,
    quality: Int?,
    maxWidth: Int?,
    promise: Promise,
    onBitmap: (FlowAccessibilityService, Bitmap, Int, (Map<String, Any?>) -> Unit) -> Unit
  ) {
    val settle = singleSettle(promise)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      settle(mapOf("ok" to false, "reason" to "api_below_30"))
      return
    }
    val service = FlowAccessibilityService.instance
    if (service == null) {
      settle(mapOf("ok" to false, "reason" to "accessibility_disabled"))
      return
    }

    val safeQuality = (quality ?: defaultQuality).coerceIn(20, 95)
    val safeMaxWidth = (maxWidth ?: defaultMaxWidth).coerceIn(240, 2160)
    val executor = ContextCompat.getMainExecutor(service)

    try {
      service.takeScreenshot(
        Display.DEFAULT_DISPLAY,
        executor,
        object : AccessibilityService.TakeScreenshotCallback {
          override fun onSuccess(screenshot: AccessibilityService.ScreenshotResult) {
            val hwBuffer = screenshot.hardwareBuffer
            var rawBitmap: Bitmap? = null
            var softBitmap: Bitmap? = null
            var scaledBitmap: Bitmap? = null
            try {
              rawBitmap = Bitmap.wrapHardwareBuffer(hwBuffer, screenshot.colorSpace)
              if (rawBitmap == null) {
                settle(mapOf("ok" to false, "reason" to "bitmap_wrap_failed"))
                return
              }
              softBitmap = rawBitmap.copy(Bitmap.Config.ARGB_8888, false)
              val targetW = safeMaxWidth.coerceAtMost(softBitmap.width)
              scaledBitmap = if (softBitmap.width > targetW) {
                val targetH = ((softBitmap.height.toFloat() / softBitmap.width.toFloat()) * targetW)
                  .roundToInt().coerceAtLeast(1)
                Bitmap.createScaledBitmap(softBitmap, targetW, targetH, true)
              } else {
                softBitmap
              }
              onBitmap(service, scaledBitmap, safeQuality, settle)
            } catch (err: Throwable) {
              settle(mapOf("ok" to false, "reason" to (err.message ?: "encode_error")))
            } finally {
              if (scaledBitmap != null && scaledBitmap !== softBitmap) scaledBitmap.recycle()
              if (softBitmap != null && softBitmap !== rawBitmap) softBitmap.recycle()
              rawBitmap?.recycle()
              try { hwBuffer.close() } catch (_: Throwable) {}
            }
          }

          override fun onFailure(errorCode: Int) {
            settle(mapOf("ok" to false, "reason" to "screenshot_error_$errorCode"))
          }
        }
      )
    } catch (err: Throwable) {
      settle(mapOf("ok" to false, "reason" to (err.message ?: "take_screenshot_failed")))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowScreenshot")

    AsyncFunction("captureScreenBase64") { quality: Int?, maxWidth: Int?, promise: Promise ->
      captureScaledBitmap(
        defaultQuality = 60,
        defaultMaxWidth = 720,
        quality = quality,
        maxWidth = maxWidth,
        promise = promise
      ) { _, bitmap, safeQuality, settle ->
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, safeQuality, out)
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        settle(
          mapOf(
            "ok" to true,
            "base64" to b64,
            "width" to bitmap.width,
            "height" to bitmap.height
          )
        )
      }
      null
    }

    AsyncFunction("captureScreenToFile") { quality: Int?, maxWidth: Int?, promise: Promise ->
      captureScaledBitmap(
        defaultQuality = 82,
        defaultMaxWidth = 1080,
        quality = quality,
        maxWidth = maxWidth,
        promise = promise
      ) { service, bitmap, safeQuality, settle ->
        val outFile = File(service.cacheDir, "palmshare_shot_${System.currentTimeMillis()}.jpg")
        try {
          FileOutputStream(outFile).use { fos ->
            bitmap.compress(Bitmap.CompressFormat.JPEG, safeQuality, fos)
            fos.flush()
          }
          settle(
            mapOf(
              "ok" to true,
              "path" to outFile.absolutePath,
              "uri" to Uri.fromFile(outFile).toString(),
              "width" to bitmap.width,
              "height" to bitmap.height,
              "sizeBytes" to outFile.length()
            )
          )
        } catch (err: Throwable) {
          try { outFile.delete() } catch (_: Throwable) {}
          settle(mapOf("ok" to false, "reason" to (err.message ?: "write_file_failed")))
        }
      }
      null
    }
  }
}
