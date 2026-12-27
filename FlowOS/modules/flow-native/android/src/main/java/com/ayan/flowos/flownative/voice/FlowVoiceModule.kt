package com.ayan.flowos.flownative.voice
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlowVoiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowVoice")

    Events("onTranscript", "onAction", "onBargeIn", "onServiceState", "onPlaybackStart", "onPlaybackEnd", "onPlaybackRms", "wake_state", "visual_step", "habit_nudge")

    OnCreate {
      FlowVoiceService.eventCallback = { eventName, payload ->
        try {
          sendEvent(eventName, payload)
        } catch (_: Throwable) {
          // Ignore if JS bridge not attached
        }
      }
    }

    AsyncFunction("startVoiceService") { config: Map<String, Any?> ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val serverUrl = config["serverUrl"]?.toString().orEmpty()
        val token = config["token"]?.toString().orEmpty()
        val durationMs = (config["sessionDurationMs"] as? Number)?.toLong() ?: (30L * 60L * 1000L)

        val intent = Intent(context, FlowVoiceService::class.java).apply {
          putExtra(FlowVoiceService.EXTRA_SERVER_URL, serverUrl)
          putExtra(FlowVoiceService.EXTRA_TOKEN, token)
          putExtra(FlowVoiceService.EXTRA_DURATION_MS, durationMs)
          (config["skipTts"] as? Boolean)?.let { putExtra(FlowVoiceService.EXTRA_SKIP_TTS, it) }
          (config["ttsLang"] as? String)?.takeIf { it.isNotBlank() }?.let { putExtra(FlowVoiceService.EXTRA_TTS_LANG, it) }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("stopVoiceService") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction null
        context.stopService(Intent(context, FlowVoiceService::class.java))
      } catch (_: Throwable) {
        // Safe stop
      }
      null
    }

    AsyncFunction("isVoiceServiceRunning") {
      return@AsyncFunction FlowVoiceService.isRunning
    }

    AsyncFunction("sendControlFrame") { json: String ->
      try {
        return@AsyncFunction FlowVoiceService.sendControlFrame(json)
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("stopReplyPlayback") {
      try {
        return@AsyncFunction FlowVoiceService.stopActivePlayback()
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }
  }
}
