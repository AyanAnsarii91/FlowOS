package com.ayan.flowos.flownative.audiofocus

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Audio ducking (AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK) and AEC/NS capability detection.
 */
class FlowAudioFocusModule : Module() {
  private var focusRequest: AudioFocusRequest? = null
  private val focusListener = AudioManager.OnAudioFocusChangeListener { /* no-op */ }

  private fun abandonInternal(context: Context?) {
    if (context == null) return
    try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focusRequest?.let { am.abandonAudioFocusRequest(it) }
        focusRequest = null
      } else {
        @Suppress("DEPRECATION")
        am.abandonAudioFocus(focusListener)
      }
    } catch (_: Throwable) {}
  }

  override fun definition() = ModuleDefinition {
    Name("FlowAudioFocus")

    OnDestroy { abandonInternal(appContext.reactContext) }

    AsyncFunction("requestDuckFocus") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "granted" to false)
      return@AsyncFunction try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val res = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
          val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(attrs)
            .setOnAudioFocusChangeListener(focusListener)
            .build()
          focusRequest = req
          am.requestAudioFocus(req)
        } else {
          @Suppress("DEPRECATION")
          am.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        }
        mapOf("ok" to true, "granted" to (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED))
      } catch (err: Throwable) {
        mapOf("ok" to false, "granted" to false, "reason" to (err.message ?: "focus_error"))
      }
    }

    AsyncFunction("abandonDuckFocus") {
      abandonInternal(appContext.reactContext)
      return@AsyncFunction mapOf("ok" to true)
    }

    AsyncFunction("getAudioCapabilities") {
      return@AsyncFunction try {
        mapOf(
          "ok" to true,
          "aecAvailable" to AcousticEchoCanceler.isAvailable(),
          "noiseSuppressorAvailable" to NoiseSuppressor.isAvailable()
        )
      } catch (err: Throwable) {
        mapOf("ok" to false, "aecAvailable" to false, "noiseSuppressorAvailable" to false)
      }
    }
  }
}
