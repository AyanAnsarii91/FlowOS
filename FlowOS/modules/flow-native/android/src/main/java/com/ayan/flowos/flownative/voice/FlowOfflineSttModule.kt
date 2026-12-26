package com.ayan.flowos.flownative.voice

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Zero-download backup offline STT module wrapping Android SpeechRecognizer
 * with EXTRA_PREFER_OFFLINE. Used behind sherpa-onnx Whisper when no model is downloaded.
 */
class FlowOfflineSttModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null

  private fun destroyRecognizer() {
    try {
      recognizer?.cancel()
      recognizer?.destroy()
    } catch (_: Throwable) {}
    recognizer = null
  }

  override fun definition() = ModuleDefinition {
    Name("FlowOfflineStt")

    OnDestroy {
      mainHandler.post { destroyRecognizer() }
    }

    AsyncFunction("isAvailable") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction SpeechRecognizer.isRecognitionAvailable(ctx)
    }

    AsyncFunction("startListening") { language: String?, promise: Promise ->
      val ctx = appContext.reactContext ?: run {
        promise.resolve(mapOf("ok" to false, "reason" to "no_context"))
        return@AsyncFunction
      }
      if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        promise.resolve(mapOf("ok" to false, "needsPermission" to "RECORD_AUDIO"))
        return@AsyncFunction
      }
      if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
        promise.resolve(mapOf("ok" to false, "reason" to "speech_recognizer_unavailable"))
        return@AsyncFunction
      }

      val langTag = when (language?.trim()?.lowercase()) {
        "hi", "hi-in" -> "hi-IN"
        "en", "en-us" -> "en-US"
        else -> "en-IN"
      }

      mainHandler.post {
        var settled = false
        val resolveOnce = { map: Map<String, Any?> ->
          if (!settled) {
            settled = true
            destroyRecognizer()
            promise.resolve(map)
          }
        }
        try {
          destroyRecognizer()
          val sr = SpeechRecognizer.createSpeechRecognizer(ctx)
          recognizer = sr
          sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
            override fun onError(error: Int) {
              resolveOnce(mapOf("ok" to false, "reason" to "stt_error_$error"))
            }
            override fun onResults(results: Bundle?) {
              val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              val text = matches?.firstOrNull()?.trim().orEmpty()
              resolveOnce(
                if (text.isNotEmpty()) mapOf("ok" to true, "text" to text, "lang" to langTag)
                else mapOf("ok" to false, "reason" to "no_match")
              )
            }
          })
          val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, langTag)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          }
          sr.startListening(intent)
        } catch (err: Throwable) {
          resolveOnce(mapOf("ok" to false, "reason" to (err.message ?: "stt_start_failed")))
        }
      }
    }

    AsyncFunction("stopListening") {
      mainHandler.post { destroyRecognizer() }
      return@AsyncFunction mapOf("ok" to true)
    }
  }
}
