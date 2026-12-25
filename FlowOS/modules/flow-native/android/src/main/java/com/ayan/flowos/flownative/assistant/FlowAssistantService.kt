package com.ayan.flowos.flownative.assistant

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService

/**
 * Registers FlowOS as a selectable Android "Default digital assistant app".
 */
class FlowAssistantService : VoiceInteractionService()

/**
 * Session service invoked by Android on Power-button long-press or corner swipe.
 */
class FlowAssistantSessionService : VoiceInteractionSessionService() {
  override fun onNewSession(args: Bundle?): VoiceInteractionSession {
    return FlowAssistantSession(this)
  }
}

/**
 * Launches the FlowOS main activity (or brings it to front) when invoked as system assistant.
 */
class FlowAssistantSession(context: Context) : VoiceInteractionSession(context) {
  override fun onShow(args: Bundle?, showFlags: Int) {
    super.onShow(args, showFlags)
    try {
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (launchIntent != null) {
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        launchIntent.putExtra("flowos_launched_as_assistant", true)
        context.startActivity(launchIntent)
      }
    } catch (_: Throwable) {
      // Safe ignore if activity cannot be started from current state
    } finally {
      hide()
    }
  }
}
