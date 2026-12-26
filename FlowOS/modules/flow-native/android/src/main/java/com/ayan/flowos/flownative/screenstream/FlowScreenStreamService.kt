package com.ayan.flowos.flownative.screenstream

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.Base64
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import com.ayan.flowos.flownative.camera.FlowFrameDelta
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/**
 * Low-FPS (default 1 fps) MediaProjection screen capture service.
 * Calls startForeground(MEDIA_PROJECTION) only after valid consent data arrives.
 */
class FlowScreenStreamService : Service() {
  private var projection: MediaProjection? = null
  private var virtualDisplay: VirtualDisplay? = null
  private var imageReader: ImageReader? = null
  private var workerThread: HandlerThread? = null
  private var workerHandler: Handler? = null
  private var lastFrameMs: Long = 0L

  private val projectionCallback = object : MediaProjection.Callback() {
    override fun onStop() {
      stopStream()
      stopSelf()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopStream()
      stopSelf()
      return START_NOT_STICKY
    }

    val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
    val data: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent?.getParcelableExtra(EXTRA_DATA, Intent::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent?.getParcelableExtra(EXTRA_DATA)
    }

    if (resultCode != Activity.RESULT_OK || data == null) {
      stateCallback?.invoke(false, "invalid_consent_data")
      stopSelf()
      return START_NOT_STICKY
    }

    val intervalMs = (intent?.getLongExtra(EXTRA_INTERVAL_MS, 1000L) ?: 1000L).coerceIn(500L, 5000L)
    val quality = (intent?.getIntExtra(EXTRA_QUALITY, 55) ?: 55).coerceIn(20, 90)
    val maxWidth = (intent?.getIntExtra(EXTRA_MAX_WIDTH, 720) ?: 720).coerceIn(240, 1440)

    startForegroundNotif()
    startCapture(resultCode, data, intervalMs, quality, maxWidth)
    return START_NOT_STICKY
  }

  private fun startForegroundNotif() {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val ch = NotificationChannel(CHANNEL_ID, "FlowOS Screen Share", NotificationManager.IMPORTANCE_LOW).apply {
        setSound(null, null)
        enableVibration(false)
      }
      nm.createNotificationChannel(ch)
    }
    val stopIntent = Intent(this, FlowScreenStreamService::class.java).apply { action = ACTION_STOP }
    val stopPending = PendingIntent.getService(
      this, NOTIF_ID, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val notif = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("FlowOS Live Screen Share")
      .setContentText("Sharing low-FPS screen preview")
      .setSmallIcon(android.R.drawable.ic_menu_view)
      .setOngoing(true)
      .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPending)
      .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    } else {
      startForeground(NOTIF_ID, notif)
    }
  }

  private fun startCapture(resultCode: Int, data: Intent, intervalMs: Long, quality: Int, maxWidth: Int) {
    stopStream()
    try {
      val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
      val mp = mpm.getMediaProjection(resultCode, data) ?: run {
        stateCallback?.invoke(false, "projection_null")
        stopSelf()
        return
      }
      projection = mp

      val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
      val dm = resources.displayMetrics
      val (srcW, srcH) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bounds = wm.maximumWindowMetrics.bounds
        bounds.width().coerceAtLeast(1) to bounds.height().coerceAtLeast(1)
      } else {
        dm.widthPixels.coerceAtLeast(1) to dm.heightPixels.coerceAtLeast(1)
      }
      val capW = maxWidth.coerceAtMost(srcW)
      val capH = ((srcH.toFloat() / srcW.toFloat()) * capW).roundToInt().coerceAtLeast(1)

      val thread = HandlerThread("FlowScreenStreamThread").apply { start() }
      val handler = Handler(thread.looper)
      workerThread = thread
      workerHandler = handler

      mp.registerCallback(projectionCallback, handler)

      val reader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2)
      imageReader = reader
      reader.setOnImageAvailableListener({ r ->
        val img = try { r.acquireLatestImage() } catch (_: Throwable) { null } ?: return@setOnImageAvailableListener
        var fullBitmap: Bitmap? = null
        var croppedBitmap: Bitmap? = null
        try {
          if (isPaused) return@setOnImageAvailableListener
          val now = System.currentTimeMillis()
          if (now - lastFrameMs < intervalMs) return@setOnImageAvailableListener
          lastFrameMs = now

          val plane = img.planes[0]
          val buf = plane.buffer
          val pixelStride = plane.pixelStride
          val rowStride = plane.rowStride
          val rowPadding = rowStride - pixelStride * capW
          fullBitmap = Bitmap.createBitmap(capW + rowPadding / pixelStride, capH, Bitmap.Config.ARGB_8888)
          fullBitmap.copyPixelsFromBuffer(buf)
          croppedBitmap = Bitmap.createBitmap(fullBitmap, 0, 0, capW, capH)

          val isBlank = isFrameBlankOrBlack(croppedBitmap)
          val hash = FlowFrameDelta.computeLumaHash(croppedBitmap)
          if (hash != 0L && hash == lastLumaHash && !isBlank) return@setOnImageAvailableListener
          lastLumaHash = hash

          val out = ByteArrayOutputStream()
          croppedBitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
          val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
          frameCallback?.invoke(b64, capW, capH, now, isBlank)
        } catch (_: Throwable) {
          // Drop malformed frame cleanly
        } finally {
          try { img.close() } catch (_: Throwable) {}
          if (croppedBitmap != null && croppedBitmap !== fullBitmap) croppedBitmap.recycle()
          fullBitmap?.recycle()
        }
      }, handler)

      virtualDisplay = mp.createVirtualDisplay(
        "FlowScreenStream",
        capW,
        capH,
        dm.densityDpi,
        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
        reader.surface,
        null,
        handler
      )
      isStreaming = true
      stateCallback?.invoke(true, null)
    } catch (err: Throwable) {
      stopStream()
      stateCallback?.invoke(false, err.message ?: "capture_start_failed")
      stopSelf()
    }
  }

  private fun isFrameBlankOrBlack(bmp: Bitmap): Boolean {
    val w = bmp.width
    val h = bmp.height
    if (w <= 0 || h <= 0) return true
    var minL = 255
    var maxL = 0
    val stepX = (w / 8).coerceAtLeast(1)
    val stepY = (h / 8).coerceAtLeast(1)
    var y = stepY / 2
    while (y < h) {
      var x = stepX / 2
      while (x < w) {
        val px = bmp.getPixel(x, y)
        val luma = (((px shr 16) and 0xff) * 30 + ((px shr 8) and 0xff) * 59 + (px and 0xff) * 11) / 100
        if (luma < minL) minL = luma
        if (luma > maxL) maxL = luma
        x += stepX
      }
      y += stepY
    }
    return maxL < 8 && (maxL - minL) < 5
  }

  private fun stopStream() {
    val wasActive = isStreaming
    isStreaming = false
    isPaused = false
    lastLumaHash = 0L
    try { virtualDisplay?.release() } catch (_: Throwable) {}
    virtualDisplay = null
    try { imageReader?.close() } catch (_: Throwable) {}
    imageReader = null
    try { projection?.unregisterCallback(projectionCallback) } catch (_: Throwable) {}
    try { projection?.stop() } catch (_: Throwable) {}
    projection = null
    try { workerThread?.quitSafely() } catch (_: Throwable) {}
    workerThread = null
    workerHandler = null
    if (wasActive) stateCallback?.invoke(false, null)
  }

  override fun onDestroy() {
    stopStream()
    super.onDestroy()
  }

  companion object {
    const val CHANNEL_ID = "flowos_screen_stream"
    const val NOTIF_ID = 9042
    const val ACTION_STOP = "com.ayan.flowos.ACTION_STOP_SCREEN_STREAM"
    const val EXTRA_RESULT_CODE = "resultCode"
    const val EXTRA_DATA = "data"
    const val EXTRA_INTERVAL_MS = "intervalMs"
    const val EXTRA_QUALITY = "quality"
    const val EXTRA_MAX_WIDTH = "maxWidth"

    @Volatile var isStreaming: Boolean = false
    @Volatile var isPaused: Boolean = false
    @Volatile var lastLumaHash: Long = 0L
    @Volatile var frameCallback: ((String, Int, Int, Long, Boolean) -> Unit)? = null
    @Volatile var stateCallback: ((Boolean, String?) -> Unit)? = null
  }
}
