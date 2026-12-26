package com.ayan.flowos.flownative.voice
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.audiofx.Visualizer
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Base64
import androidx.core.app.NotificationCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.math.sqrt

class FlowVoiceService : Service() {
  private var audioRecord: AudioRecord? = null
  private var mediaPlayer: MediaPlayer? = null
  private var visualizer: Visualizer? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var webSocket: WebSocket? = null
  private var httpClient: OkHttpClient? = null
  private var recordingThread: Thread? = null
  private val wsHandler = Handler(Looper.getMainLooper())
  private var wsReconnectRunnable: Runnable? = null
  private var wsReconnectDelayMs: Long = 2000L

  @Volatile private var running = false
  @Volatile private var explicitStop = false
  @Volatile private var isPlayingReply = false
  private var serverUrl: String = ""
  private var authToken: String = ""
  private var sessionEndAtMs: Long = 0L

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_PAUSE) {
      explicitStop = true
      stopSelf()
      return START_NOT_STICKY
    }
    explicitStop = false
    wsReconnectDelayMs = 2000L

    serverUrl = intent?.getStringExtra(EXTRA_SERVER_URL).orEmpty()
    authToken = intent?.getStringExtra(EXTRA_TOKEN).orEmpty()
    val durationMs = intent?.getLongExtra(EXTRA_DURATION_MS, 30L * 60L * 1000L) ?: (30L * 60L * 1000L)
    sessionEndAtMs = System.currentTimeMillis() + durationMs
    activeInstance = this

    startForegroundWithNotification()
    acquirePartialWakeLock(durationMs)
    connectWebSocket()
    startPcmLoop()

    isRunning = true
    eventCallback?.invoke("onServiceState", mapOf("running" to true))
    return START_STICKY
  }

  override fun onDestroy() {
    explicitStop = true
    running = false
    isRunning = false
    activeInstance = null
    wsReconnectRunnable?.let { wsHandler.removeCallbacks(it) }
    wsReconnectRunnable = null
    stopReplyPlayback()
    try { audioRecord?.stop() } catch (_: Throwable) {}
    try { audioRecord?.release() } catch (_: Throwable) {}
    audioRecord = null
    try { webSocket?.close(1000, "Session stopped") } catch (_: Throwable) {}
    webSocket = null
    try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Throwable) {}
    wakeLock = null
    eventCallback?.invoke("onServiceState", mapOf("running" to false))
    super.onDestroy()
  }

  private fun startForegroundWithNotification() {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL_ID, "FlowOS Live Voice", NotificationManager.IMPORTANCE_LOW).apply {
        setSound(null, null)
        enableVibration(false)
      }
      nm.createNotificationChannel(channel)
    }

    val pauseIntent = Intent(this, FlowVoiceService::class.java).apply { action = ACTION_PAUSE }
    val pausePending = PendingIntent.getService(
      this, 101, pauseIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("FlowOS is listening")
      .setContentText("Hands-free voice session active")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setOngoing(true)
      .addAction(android.R.drawable.ic_media_pause, "Pause", pausePending)
      .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(NOTIF_ID, notification)
    }
  }

  private fun acquirePartialWakeLock(durationMs: Long) {
    val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
    if (wakeLock?.isHeld == true) return
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FlowOS::VoiceWakeLock").apply {
      acquire(durationMs + 5000L)
    }
  }

  @Suppress("DEPRECATION")
  private fun wakeScreenBriefly() {
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      if (pm.isInteractive) return
      val screenLock = pm.newWakeLock(
        PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
        "FlowOS::ScreenWake"
      )
      screenLock.acquire(6000L)
    } catch (_: Throwable) {}
  }

  private fun isDeviceLocked(): Boolean {
    val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager ?: return false
    return km.isKeyguardLocked
  }

  private fun connectWebSocket() {
    if (serverUrl.isBlank()) return
    val wsBase = serverUrl.trimEnd('/')
      .replaceFirst("https://", "wss://")
      .replaceFirst("http://", "ws://")
    val url = "$wsBase/ws/live-voice" + if (authToken.isNotBlank()) "?token=$authToken" else ""

    httpClient = OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).build()
    val request = Request.Builder().url(url).build()

    webSocket = httpClient?.newWebSocket(request, object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        wsReconnectDelayMs = 2000L
        eventCallback?.invoke("onServiceState", mapOf("running" to running, "wsConnected" to true))
      }
      override fun onMessage(webSocket: WebSocket, text: String) {
        handleServerMessage(text)
      }
      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        if (!explicitStop && running && System.currentTimeMillis() < sessionEndAtMs) {
          scheduleWsReconnect()
        }
      }
      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        eventCallback?.invoke("onServiceState", mapOf("running" to running, "wsError" to (t.message ?: "ws_error")))
        if (!explicitStop && running && System.currentTimeMillis() < sessionEndAtMs) {
          scheduleWsReconnect()
        }
      }
    })
  }

  private fun scheduleWsReconnect() {
    if (explicitStop || !running || System.currentTimeMillis() >= sessionEndAtMs) return
    wsReconnectRunnable?.let { wsHandler.removeCallbacks(it) }
    val delay = wsReconnectDelayMs
    wsReconnectDelayMs = (wsReconnectDelayMs * 2L).coerceAtMost(15000L)
    val task = Runnable {
      if (!explicitStop && running && System.currentTimeMillis() < sessionEndAtMs) {
        try { webSocket?.cancel() } catch (_: Throwable) {}
        connectWebSocket()
      }
    }
    wsReconnectRunnable = task
    wsHandler.postDelayed(task, delay)
  }

  private fun handleServerMessage(raw: String) {
    try {
      val msg = JSONObject(raw)
      when (msg.optString("type")) {
        "transcript" -> {
          eventCallback?.invoke("onTranscript", mapOf("text" to msg.optString("text")))
        }
        "reply" -> {
          val replyText = msg.optString("text")
          val actionType = if (msg.isNull("action")) "" else msg.optString("action", "").trim()
          val paramsObj = msg.optJSONObject("params")
          wakeScreenBriefly()

          if (actionType.isNotBlank() && isDeviceLocked() && SENSITIVE_ACTIONS.contains(actionType.uppercase())) {
            eventCallback?.invoke("onTranscript", mapOf("text" to "Please unlock your phone first."))
            return
          }

          if (actionType.isNotBlank()) {
            eventCallback?.invoke(
              "onAction",
              mapOf("type" to actionType, "payload" to (paramsObj?.toString() ?: "{}"))
            )
          }
          if (replyText.isNotBlank()) {
            val emotion = msg.optString("emotion", "neutral")
            val avatarAction = msg.optString("avatarAction", "none")
            eventCallback?.invoke(
              "onTranscript",
              mapOf("text" to replyText, "isReply" to true, "emotion" to emotion, "avatarAction" to avatarAction)
            )
          }
        }
        "audio" -> {
          val b64 = msg.optString("data")
          if (b64.isNotBlank()) playBase64Mp3(b64)
        }
      }
    } catch (_: Throwable) {}
  }

  private fun playBase64Mp3(b64: String) {
    stopReplyPlayback()
    try {
      val bytes = Base64.decode(b64, Base64.DEFAULT)
      val tmp = File(cacheDir, "flowos-ws-reply.mp3")
      tmp.writeBytes(bytes)
      mediaPlayer = MediaPlayer().apply {
        setDataSource(tmp.absolutePath)
        setOnPreparedListener { mp ->
          val dur = try { mp.duration } catch (_: Throwable) { 0 }
          isPlayingReply = true
          mp.start()
          eventCallback?.invoke("onPlaybackStart", mapOf("durationMs" to dur))
          attachVisualizer(mp.audioSessionId)
        }
        setOnCompletionListener {
          releaseVisualizer()
          if (isPlayingReply) {
            isPlayingReply = false
            eventCallback?.invoke("onPlaybackEnd", emptyMap<String, Any?>())
          }
        }
        setOnErrorListener { _, _, _ ->
          releaseVisualizer()
          if (isPlayingReply) {
            isPlayingReply = false
            eventCallback?.invoke("onPlaybackEnd", emptyMap<String, Any?>())
          }
          true
        }
        prepareAsync()
      }
    } catch (_: Throwable) {
      releaseVisualizer()
      isPlayingReply = false
      eventCallback?.invoke("onPlaybackEnd", emptyMap<String, Any?>())
    }
  }

  private fun attachVisualizer(sessionId: Int) {
    releaseVisualizer()
    if (sessionId <= 0) return
    try {
      var lastEmitMs = 0L
      visualizer = Visualizer(sessionId).apply {
        captureSize = Visualizer.getCaptureSizeRange()[0].coerceAtMost(256)
        setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
          override fun onWaveFormDataCapture(v: Visualizer?, waveform: ByteArray?, samplingRate: Int) {
            if (waveform == null || waveform.isEmpty() || !isPlayingReply) return
            val now = System.currentTimeMillis()
            if (now - lastEmitMs < 45L) return
            lastEmitMs = now
            var sum = 0.0
            for (b in waveform) {
              val centered = (b.toInt() and 0xFF) - 128
              sum += centered * centered
            }
            val rms = (sqrt(sum / waveform.size) / 128.0).coerceIn(0.0, 1.0)
            eventCallback?.invoke("onPlaybackRms", mapOf("rms" to rms))
          }
          override fun onFftDataCapture(v: Visualizer?, fft: ByteArray?, samplingRate: Int) {}
        }, Visualizer.getMaxCaptureRate() / 2, true, false)
        enabled = true
      }
    } catch (_: Throwable) {
      releaseVisualizer()
    }
  }

  private fun releaseVisualizer() {
    try { visualizer?.enabled = false } catch (_: Throwable) {}
    try { visualizer?.release() } catch (_: Throwable) {}
    visualizer = null
  }

  private fun stopReplyPlayback() {
    val wasPlaying = isPlayingReply
    isPlayingReply = false
    releaseVisualizer()
    try { mediaPlayer?.stop() } catch (_: Throwable) {}
    try { mediaPlayer?.release() } catch (_: Throwable) {}
    mediaPlayer = null
    if (wasPlaying) {
      eventCallback?.invoke("onPlaybackEnd", emptyMap<String, Any?>())
    }
  }

  private fun startPcmLoop() {
    if (running) return
    running = true
    recordingThread = thread(start = true, name = "FlowVoicePcmThread") {
      val sampleRate = 16000
      val minBuf = AudioRecord.getMinBufferSize(
        sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
      ).coerceAtLeast(3200)

      val recorder = try {
        AudioRecord(
          MediaRecorder.AudioSource.VOICE_COMMUNICATION,
          sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, minBuf * 2
        )
      } catch (_: Throwable) {
        null
      } ?: run {
        stopSelf()
        return@thread
      }

      audioRecord = recorder
      val frame = ByteArray(1600) // ~50ms at 16kHz 16-bit mono
      val pcmBuffer = ByteArrayOutputStream()
      var speechActive = false
      var speechStartMs = 0L
      var lastVoiceMs = 0L
      var bargeHits = 0

      try {
        recorder.startRecording()
        while (running && System.currentTimeMillis() < sessionEndAtMs) {
          val read = recorder.read(frame, 0, frame.size)
          if (read <= 0) continue

          val rms = computeRms(frame, read)
          val now = System.currentTimeMillis()

          if (isPlayingReply) {
            if (rms > BARGE_IN_RMS) {
              bargeHits += 1
              if (bargeHits >= 3) {
                bargeHits = 0
                stopReplyPlayback()
                eventCallback?.invoke("onBargeIn", mapOf("rms" to rms))
              }
            } else {
              bargeHits = 0
            }
            continue
          }

          if (rms > SPEECH_RMS_THRESHOLD) {
            if (!speechActive) {
              speechActive = true
              speechStartMs = now
              pcmBuffer.reset()
            }
            lastVoiceMs = now
            pcmBuffer.write(frame, 0, read)
          } else if (speechActive) {
            pcmBuffer.write(frame, 0, read)
            val silenceMs = now - lastVoiceMs
            val totalMs = now - speechStartMs
            if (silenceMs >= 550L || totalMs >= 8000L) {
              if (totalMs >= 400L) {
                val wavBytes = wrapPcmAsWav(pcmBuffer.toByteArray(), sampleRate)
                webSocket?.send(wavBytes.toByteString())
              }
              speechActive = false
              pcmBuffer.reset()
            }
          }
        }
      } catch (_: Throwable) {
      } finally {
        try { recorder.stop() } catch (_: Throwable) {}
        try { recorder.release() } catch (_: Throwable) {}
      }
    }
  }

  private fun computeRms(buffer: ByteArray, length: Int): Double {
    var sum = 0.0
    var count = 0
    var i = 0
    while (i + 1 < length) {
      val sample = ((buffer[i + 1].toInt() shl 8) or (buffer[i].toInt() and 0xFF)).toShort()
      sum += (sample * sample).toDouble()
      count += 1
      i += 2
    }
    return if (count > 0) sqrt(sum / count) else 0.0
  }

  private fun wrapPcmAsWav(pcm: ByteArray, sampleRate: Int): ByteArray {
    val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
    header.put("RIFF".toByteArray())
    header.putInt(36 + pcm.size)
    header.put("WAVE".toByteArray())
    header.put("fmt ".toByteArray())
    header.putInt(16)
    header.putShort(1) // PCM
    header.putShort(1) // Mono
    header.putInt(sampleRate)
    header.putInt(sampleRate * 2)
    header.putShort(2)
    header.putShort(16)
    header.put("data".toByteArray())
    header.putInt(pcm.size)
    return header.array() + pcm
  }

  companion object {
    const val CHANNEL_ID = "flowos_voice_channel"
    const val NOTIF_ID = 9001
    const val ACTION_PAUSE = "com.ayan.flowos.ACTION_PAUSE_VOICE"
    const val EXTRA_SERVER_URL = "serverUrl"
    const val EXTRA_TOKEN = "token"
    const val EXTRA_DURATION_MS = "sessionDurationMs"
    private const val SPEECH_RMS_THRESHOLD = 900.0
    private const val BARGE_IN_RMS = 1800.0
    private val SENSITIVE_ACTIONS = setOf("WHATSAPP_SEND", "WHATSAPP_MSG", "PLAYSTORE_INSTALL", "PLAY_STORE", "CALL_PHONE")

    @Volatile var isRunning: Boolean = false
    @Volatile var activeInstance: FlowVoiceService? = null
    @Volatile var eventCallback: ((String, Map<String, Any?>) -> Unit)? = null

    fun sendControlFrame(json: String): Boolean {
      return try {
        val ws = activeInstance?.webSocket ?: return false
        ws.send(json)
      } catch (_: Throwable) {
        false
      }
    }

    fun stopActivePlayback(): Boolean {
      return try {
        val svc = activeInstance ?: return false
        svc.stopReplyPlayback()
        true
      } catch (_: Throwable) {
        false
      }
    }
  }
}
