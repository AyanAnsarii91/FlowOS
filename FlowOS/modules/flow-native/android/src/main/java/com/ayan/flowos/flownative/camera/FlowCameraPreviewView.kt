package com.ayan.flowos.flownative.camera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import android.view.TextureView
import androidx.core.content.ContextCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Zero-lag GPU Camera2 TextureView preview (30-60fps, zero React base64 churn).
 * Supports props: facing ("front" | "back") and active (Boolean).
 */
class FlowCameraPreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val textureView = TextureView(context)
  private var cameraDevice: CameraDevice? = null
  private var captureSession: CameraCaptureSession? = null
  private var workerThread: HandlerThread? = null
  private var workerHandler: Handler? = null

  private var facing: String = "back"
  private var isActiveProp: Boolean = false
  private var surfaceReady: Boolean = false

  init {
    addView(textureView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    textureView.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
      override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
        surfaceReady = true
        if (isActiveProp) startPreview()
      }
      override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {}
      override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
        surfaceReady = false
        stopPreview()
        return true
      }
      override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}
    }
  }

  fun setFacing(value: String?) {
    val next = if (value?.trim()?.lowercase() == "front") "front" else "back"
    if (next == facing) return
    facing = next
    if (isActiveProp && surfaceReady) {
      stopPreview()
      startPreview()
    }
  }

  fun setActive(active: Boolean) {
    if (active == isActiveProp) return
    isActiveProp = active
    if (active && surfaceReady) startPreview() else stopPreview()
  }

  private fun findCameraId(cm: CameraManager): String? {
    val target = if (facing == "front") CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    for (id in cm.cameraIdList) {
      if (cm.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == target) return id
    }
    return cm.cameraIdList.firstOrNull()
  }

  @SuppressLint("MissingPermission")
  private fun startPreview() {
    if (cameraDevice != null) return
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return
    val st = textureView.surfaceTexture ?: return
    try {
      val cm = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val camId = findCameraId(cm) ?: return
      val thread = HandlerThread("FlowCameraPreviewThread").apply { start() }
      val handler = Handler(thread.looper)
      workerThread = thread
      workerHandler = handler

      st.setDefaultBufferSize(1280, 720)
      val surface = Surface(st)
      cm.openCamera(camId, object : CameraDevice.StateCallback() {
        override fun onOpened(camera: CameraDevice) {
          if (!isActiveProp) { camera.close(); return }
          cameraDevice = camera
          try {
            val req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(surface) }
            @Suppress("DEPRECATION")
            camera.createCaptureSession(listOf(surface), object : CameraCaptureSession.StateCallback() {
              override fun onConfigured(session: CameraCaptureSession) {
                if (!isActiveProp) { session.close(); return }
                captureSession = session
                try { session.setRepeatingRequest(req.build(), null, handler) } catch (_: Throwable) {}
              }
              override fun onConfigureFailed(session: CameraCaptureSession) { stopPreview() }
            }, handler)
          } catch (_: Throwable) {
            stopPreview()
          }
        }
        override fun onDisconnected(camera: CameraDevice) { stopPreview() }
        override fun onError(camera: CameraDevice, error: Int) { stopPreview() }
      }, handler)
    } catch (_: Throwable) {
      stopPreview()
    }
  }

  private fun stopPreview() {
    try { captureSession?.stopRepeating() } catch (_: Throwable) {}
    try { captureSession?.close() } catch (_: Throwable) {}
    captureSession = null
    try { cameraDevice?.close() } catch (_: Throwable) {}
    cameraDevice = null
    try { workerThread?.quitSafely() } catch (_: Throwable) {}
    workerThread = null
    workerHandler = null
  }

  override fun onDetachedFromWindow() {
    stopPreview()
    super.onDetachedFromWindow()
  }
}
