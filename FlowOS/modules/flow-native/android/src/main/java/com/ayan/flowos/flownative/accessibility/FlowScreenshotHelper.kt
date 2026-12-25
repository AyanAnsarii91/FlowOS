package com.ayan.flowos.flownative.accessibility

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.os.Build
import android.util.Base64
import android.view.Display
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/**
 * Live screen snapshot helper for vision fallback (API 30+ AccessibilityService.takeScreenshot).
 * Downscales and JPEG-compresses to keep token & bandwidth costs low.
 */
class FlowScreenshotHelper : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowScreenshot")

    AsyncFunction("captureScreenBase64") { quality: Int?, maxWidth: Int?, promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
        promise.resolve(mapOf("ok" to false, "reason" to "api_below_30"))
        return@AsyncFunction null
      }
      val service = FlowAccessibilityService.instance
      if (service == null) {
        promise.resolve(mapOf("ok" to false, "reason" to "accessibility_disabled"))
        return@AsyncFunction null
      }

      val safeQuality = (quality ?: 60).coerceIn(20, 95)
      val safeMaxWidth = (maxWidth ?: 720).coerceIn(240, 2160)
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
                  promise.resolve(mapOf("ok" to false, "reason" to "bitmap_wrap_failed"))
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
                val out = ByteArrayOutputStream()
                scaledBitmap.compress(Bitmap.CompressFormat.JPEG, safeQuality, out)
                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                promise.resolve(
                  mapOf(
                    "ok" to true,
                    "base64" to b64,
                    "width" to scaledBitmap.width,
                    "height" to scaledBitmap.height
                  )
                )
              } catch (err: Throwable) {
                promise.resolve(mapOf("ok" to false, "reason" to (err.message ?: "encode_error")))
              } finally {
                if (scaledBitmap != null && scaledBitmap !== softBitmap) scaledBitmap.recycle()
                if (softBitmap != null && softBitmap !== rawBitmap) softBitmap.recycle()
                rawBitmap?.recycle()
                try { hwBuffer.close() } catch (_: Throwable) {}
              }
            }

            override fun onFailure(errorCode: Int) {
              promise.resolve(mapOf("ok" to false, "reason" to "screenshot_error_$errorCode"))
            }
          }
        )
      } catch (err: Throwable) {
        promise.resolve(mapOf("ok" to false, "reason" to (err.message ?: "take_screenshot_failed")))
      }
      null
    }
  }
}
