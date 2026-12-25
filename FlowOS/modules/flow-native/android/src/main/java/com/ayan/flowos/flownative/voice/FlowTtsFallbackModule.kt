package com.ayan.flowos.flownative.voice

import android.content.Context
import android.speech.tts.TextToSpeech
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

/**
 * Offline Android TextToSpeech fallback module used when msedge-tts fails or times out.
 */
class FlowTtsFallbackModule : Module() {
  private var tts: TextToSpeech? = null
  @Volatile private var ready: Boolean = false
  @Volatile private var initializing: Boolean = false
  private var pendingText: String? = null
  private var pendingLang: String? = null

  private fun resolveLocale(lang: String?): Locale {
    val clean = lang?.trim()?.lowercase().orEmpty()
    return when {
      clean.startsWith("hi") -> Locale("hi", "IN")
      clean.startsWith("en-in") || clean == "en" -> Locale("en", "IN")
      clean.isNotEmpty() -> Locale.forLanguageTag(clean)
      else -> Locale.getDefault()
    }
  }

  private fun ensureInit(context: Context, onReady: ((Boolean) -> Unit)? = null) {
    if (ready && tts != null) {
      onReady?.invoke(true)
      return
    }
    if (initializing) return
    initializing = true
    try {
      tts = TextToSpeech(context.applicationContext) { status ->
        initializing = false
        ready = (status == TextToSpeech.SUCCESS)
        if (ready) {
          val queued = pendingText
          val queuedLang = pendingLang
          pendingText = null
          pendingLang = null
          if (!queued.isNullOrBlank()) {
            speakInternal(queued, queuedLang)
          }
        }
        onReady?.invoke(ready)
      }
    } catch (_: Throwable) {
      initializing = false
      ready = false
      onReady?.invoke(false)
    }
  }

  private fun speakInternal(text: String, lang: String?): Boolean {
    val engine = tts ?: return false
    return try {
      engine.language = resolveLocale(lang)
      val res = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "flowos_${System.currentTimeMillis()}")
      res == TextToSpeech.SUCCESS
    } catch (_: Throwable) {
      false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowTtsFallback")

    OnDestroy {
      try {
        tts?.stop()
        tts?.shutdown()
      } catch (_: Throwable) {
        // Safe ignore on teardown
      }
      tts = null
      ready = false
      initializing = false
      pendingText = null
      pendingLang = null
    }

    AsyncFunction("speakFallback") { text: String, lang: String? ->
      val clean = text.trim()
      if (clean.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_text")
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (!ready || tts == null) {
        pendingText = clean
        pendingLang = lang
        ensureInit(context)
        return@AsyncFunction mapOf("ok" to true, "speaking" to true, "queued" to true)
      }
      val ok = speakInternal(clean, lang)
      return@AsyncFunction if (ok) {
        mapOf("ok" to true, "speaking" to true)
      } else {
        mapOf("ok" to false, "reason" to "speak_failed")
      }
    }

    AsyncFunction("stopFallback") {
      try {
        tts?.stop()
      } catch (_: Throwable) {
        // Safe ignore
      }
      return@AsyncFunction mapOf("ok" to true)
    }

    AsyncFunction("isTtsAvailable") {
      return@AsyncFunction mapOf("ok" to true, "available" to (ready || tts != null))
    }
  }
}
