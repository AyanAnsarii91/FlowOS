package com.ayan.flowos.flownative.media
import android.content.Context
import android.media.AudioManager
import android.os.SystemClock
import android.view.KeyEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Lightweight Android media key dispatcher to control background music/podcast apps.
 */
class FlowMediaModule : Module() {
  private fun resolveKeyCode(action: String): Int? = when (action.trim().lowercase()) {
    "playpause", "play_pause", "toggle" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
    "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
    "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
    "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
    "previous", "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
    "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
    else -> null
  }

  override fun definition() = ModuleDefinition {
    Name("FlowMedia")

    AsyncFunction("sendMediaKey") { action: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val keyCode = resolveKeyCode(action)
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "unknown_media_action")
      try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val eventTime = SystemClock.uptimeMillis()
        am.dispatchMediaKeyEvent(KeyEvent(eventTime, eventTime, KeyEvent.ACTION_DOWN, keyCode, 0))
        am.dispatchMediaKeyEvent(KeyEvent(eventTime, eventTime, KeyEvent.ACTION_UP, keyCode, 0))
        return@AsyncFunction mapOf("ok" to true, "action" to action)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "media_key_error"))
      }
    }
  }
}
