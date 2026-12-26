package com.ayan.flowos.flownative.camera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/**
 * Low-FPS (default 1 fps) Camera2 JPEG frame streamer for live vision mode.
 */
class FlowCameraStreamModule : Module() {
  private var cameraDevice: CameraDevice? = null
  private var captureSession: CameraCaptureSession? = null
  private var imageReader: ImageReader? = null
  private var workerThread: HandlerThread? = null
  private var workerHandler: Handler? = null

  @Volatile private var streaming = false
  @Volatile private var paused = false
  @Volatile private var currentFacing = "back"
  @Volatile private var lastLumaHash = 0L
  @Volatile private var latestJpegB64: String? = null
  private var lastFrameMs = 0L
  private var lastIntervalMs = 1000L
  private var lastQuality = 55
  private var lastMaxWidth = 640

  private fun safeEmit(name: String, payload: Map<String, Any?>) {
    try { sendEvent(name, payload) } catch (_: Throwable) {}
  }

  private fun findCameraId(cm: CameraManager, facing: String): String? {
    val target = if (facing == "front") CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    for (id in cm.cameraIdList) {
      if (cm.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == target) return id
    }
    return cm.cameraIdList.firstOrNull()
  }

  private fun stopInternal(emitEvent: Boolean = true) {
    val wasActive = streaming
    streaming = false
    paused = false
    lastLumaHash = 0L
    latestJpegB64 = null
    try { captureSession?.stopRepeating() } catch (_: Throwable) {}
    try { captureSession?.close() } catch (_: Throwable) {}
    captureSession = null
    try { cameraDevice?.close() } catch (_: Throwable) {}
    cameraDevice = null
    try { imageReader?.close() } catch (_: Throwable) {}
    imageReader = null
    try { workerThread?.quitSafely() } catch (_: Throwable) {}
    workerThread = null
    workerHandler = null
    if (emitEvent && wasActive) safeEmit("onCameraStreamState", mapOf("active" to false))
  }

  @SuppressLint("MissingPermission")
  private fun startInternal(facing: String, intervalMs: Long, quality: Int, maxWidth: Int): Map<String, Any?> {
    val context = appContext.reactContext ?: return mapOf("ok" to false, "reason" to "no_context")
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      return mapOf("ok" to false, "needsPermission" to "CAMERA")
    }
    stopInternal(emitEvent = false)
    val normFacing = if (facing.trim().lowercase() == "front") "front" else "back"
    currentFacing = normFacing
    lastIntervalMs = intervalMs.coerceIn(500L, 5000L)
    lastQuality = quality.coerceIn(20, 90)
    lastMaxWidth = maxWidth.coerceIn(240, 1440)

    return try {
      val cm = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val camId = findCameraId(cm, normFacing) ?: return mapOf("ok" to false, "reason" to "no_camera_found")
      val thread = HandlerThread("FlowCameraStreamThread").apply { start() }
      val handler = Handler(thread.looper)
      workerThread = thread
      workerHandler = handler

      val reader = ImageReader.newInstance(lastMaxWidth, (lastMaxWidth * 0.75).roundToInt(), ImageFormat.JPEG, 2)
      imageReader = reader
      reader.setOnImageAvailableListener({ r ->
        val img = try { r.acquireLatestImage() } catch (_: Throwable) { null } ?: return@setOnImageAvailableListener
        var bmp: Bitmap? = null
        var scaled: Bitmap? = null
        try {
          if (paused) return@setOnImageAvailableListener
          val now = System.currentTimeMillis()
          if (now - lastFrameMs < lastIntervalMs) return@setOnImageAvailableListener
          lastFrameMs = now

          val buf = img.planes[0].buffer
          val bytes = ByteArray(buf.remaining())
          buf.get(bytes)
          bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return@setOnImageAvailableListener
          scaled = if (bmp.width > lastMaxWidth) {
            val h = ((bmp.height.toFloat() / bmp.width.toFloat()) * lastMaxWidth).roundToInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(bmp, lastMaxWidth, h, true)
          } else bmp

          val hash = FlowFrameDelta.computeLumaHash(scaled)
          if (hash != 0L && hash == lastLumaHash && latestJpegB64 != null) return@setOnImageAvailableListener
          lastLumaHash = hash

          val out = ByteArrayOutputStream()
          scaled.compress(Bitmap.CompressFormat.JPEG, lastQuality, out)
          val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
          latestJpegB64 = b64
          safeEmit("onCameraFrame", mapOf("base64" to b64, "width" to scaled.width, "height" to scaled.height, "facing" to currentFacing, "ts" to now))
        } catch (_: Throwable) {
        } finally {
          try { img.close() } catch (_: Throwable) {}
          if (scaled != null && scaled !== bmp) scaled.recycle()
          bmp?.recycle()
        }
      }, handler)

      cm.openCamera(camId, object : CameraDevice.StateCallback() {
        override fun onOpened(camera: CameraDevice) {
          cameraDevice = camera
          try {
            val req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(reader.surface) }
            @Suppress("DEPRECATION")
            camera.createCaptureSession(listOf(reader.surface), object : CameraCaptureSession.StateCallback() {
              override fun onConfigured(session: CameraCaptureSession) {
                captureSession = session
                try {
                  session.setRepeatingRequest(req.build(), null, handler)
                  streaming = true
                  safeEmit("onCameraStreamState", mapOf("active" to true, "facing" to currentFacing))
                } catch (err: Throwable) {
                  stopInternal()
                  safeEmit("onCameraStreamState", mapOf("active" to false, "reason" to (err.message ?: "preview_failed")))
                }
              }
              override fun onConfigureFailed(session: CameraCaptureSession) {
                stopInternal()
                safeEmit("onCameraStreamState", mapOf("active" to false, "reason" to "session_config_failed"))
              }
            }, handler)
          } catch (err: Throwable) {
            stopInternal()
            safeEmit("onCameraStreamState", mapOf("active" to false, "reason" to (err.message ?: "session_failed")))
          }
        }
        override fun onDisconnected(camera: CameraDevice) { stopInternal() }
        override fun onError(camera: CameraDevice, error: Int) {
          stopInternal()
          safeEmit("onCameraStreamState", mapOf("active" to false, "reason" to "camera_error_$error"))
        }
      }, handler)

      mapOf("ok" to true, "facing" to normFacing)
    } catch (err: Throwable) {
      stopInternal()
      mapOf("ok" to false, "reason" to (err.message ?: "camera_open_failed"))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowCameraStream")
    Events("onCameraFrame", "onCameraStreamState")

    OnDestroy { stopInternal(emitEvent = false) }

    AsyncFunction("startCameraStream") { facing: String?, intervalMs: Long?, quality: Int?, maxWidth: Int? ->
      return@AsyncFunction startInternal(facing ?: "back", intervalMs ?: 1000L, quality ?: 55, maxWidth ?: 640)
    }

    AsyncFunction("stopCameraStream") {
      stopInternal(emitEvent = true)
      return@AsyncFunction mapOf("ok" to true)
    }

    AsyncFunction("switchCamera") { facing: String? ->
      val next = facing?.trim()?.lowercase()?.takeIf { it == "front" || it == "back" }
        ?: if (currentFacing == "front") "back" else "front"
      return@AsyncFunction startInternal(next, lastIntervalMs, lastQuality, lastMaxWidth)
    }

    AsyncFunction("isStreaming") {
      return@AsyncFunction mapOf("ok" to true, "streaming" to streaming, "paused" to paused, "facing" to currentFacing)
    }

    AsyncFunction("pauseStream") {
      paused = true
      return@AsyncFunction mapOf("ok" to true, "paused" to true)
    }

    AsyncFunction("resumeStream") {
      paused = false
      lastLumaHash = 0L
      return@AsyncFunction mapOf("ok" to true, "paused" to false)
    }

    AsyncFunction("captureSnapshotBase64") { maxWidth: Int?, quality: Int? ->
      val cached = latestJpegB64
      return@AsyncFunction if (!cached.isNullOrEmpty()) {
        mapOf("ok" to true, "base64" to cached, "facing" to currentFacing)
      } else {
        mapOf("ok" to false, "reason" to "no_frame_cached", "maxWidth" to (maxWidth ?: lastMaxWidth), "quality" to (quality ?: lastQuality))
      }
    }
  }
}
