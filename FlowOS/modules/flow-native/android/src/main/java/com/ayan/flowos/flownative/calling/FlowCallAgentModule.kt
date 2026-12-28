package com.ayan.flowos.flownative.calling

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.TelecomManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Native SIM Call Control module for FlowOS AI Calling Agent (Android 8-15 / ColorOS safe).
 * Gracefully checks runtime permissions and never crashes if a permission is denied.
 */
class FlowCallAgentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowCallAgent")

    Events("onCallStateChanged")

    OnDestroy {
      FlowCallStateHelper.stopMonitor()
    }

    AsyncFunction("getCallPermissionsStatus") {
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf(
        "callPhone" to false, "answerCalls" to false, "phoneState" to false, "contacts" to false
      )
      return@AsyncFunction mapOf(
        "callPhone" to FlowCallStateHelper.hasPerm(ctx, Manifest.permission.CALL_PHONE),
        "answerCalls" to FlowCallStateHelper.hasPerm(ctx, Manifest.permission.ANSWER_PHONE_CALLS),
        "phoneState" to FlowCallStateHelper.hasPerm(ctx, Manifest.permission.READ_PHONE_STATE),
        "contacts" to FlowCallStateHelper.hasPerm(ctx, Manifest.permission.READ_CONTACTS)
      )
    }

    AsyncFunction("placeCall") { phoneNumber: String, enableSpeaker: Boolean? ->
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val clean = phoneNumber.trim().replace(Regex("[^0-9+*#]"), "")
      if (clean.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_number")
      val uri = Uri.fromParts("tel", clean, null)
      val speaker = enableSpeaker ?: true
      val canCall = FlowCallStateHelper.hasPerm(ctx, Manifest.permission.CALL_PHONE)

      return@AsyncFunction try {
        if (canCall) {
          val tm = ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
          if (tm != null) {
            val extras = Bundle().apply {
              putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, speaker)
            }
            tm.placeCall(uri, extras)
            if (speaker) FlowCallStateHelper.setSpeakerphone(ctx, true)
            mapOf("ok" to true, "mode" to "call", "number" to clean, "speaker" to speaker)
          } else {
            ctx.startActivity(Intent(Intent.ACTION_CALL, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            mapOf("ok" to true, "mode" to "call", "number" to clean, "speaker" to false)
          }
        } else {
          ctx.startActivity(Intent(Intent.ACTION_DIAL, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          mapOf("ok" to true, "mode" to "dial", "number" to clean, "speaker" to false)
        }
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "place_call_failed"))
      }
    }

    AsyncFunction("answerIncomingCall") { enableSpeaker: Boolean? ->
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_26")
      }
      if (!FlowCallStateHelper.hasPerm(ctx, Manifest.permission.ANSWER_PHONE_CALLS)) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "answer_permission_denied")
      }
      return@AsyncFunction try {
        val tm = ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
          ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_telecom_manager")
        @Suppress("DEPRECATION")
        tm.acceptRingingCall()
        val speakerOk = if (enableSpeaker != false) FlowCallStateHelper.setSpeakerphone(ctx, true) else false
        mapOf("ok" to true, "speaker" to speakerOk)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "answer_failed"))
      }
    }

    AsyncFunction("endActiveCall") {
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_28")
      }
      if (!FlowCallStateHelper.hasPerm(ctx, Manifest.permission.ANSWER_PHONE_CALLS)) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "answer_permission_denied")
      }
      return@AsyncFunction try {
        val tm = ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
          ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_telecom_manager")
        @Suppress("DEPRECATION")
        val ended = tm.endCall()
        FlowCallStateHelper.setSpeakerphone(ctx, false)
        mapOf("ok" to ended, "ended" to ended)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "end_call_failed"))
      }
    }

    AsyncFunction("setSpeakerphone") { enabled: Boolean ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowCallStateHelper.setSpeakerphone(ctx, enabled)
    }

    AsyncFunction("lookupContactName") { phoneNumber: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction ""
      return@AsyncFunction FlowCallStateHelper.lookupContactName(ctx, phoneNumber)
    }

    AsyncFunction("findContactByName") { query: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, String>>()
      return@AsyncFunction FlowCallStateHelper.findContactByName(ctx, query)
    }

    AsyncFunction("startCallStateMonitor") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction FlowCallStateHelper.startMonitor(ctx) { payload ->
        try { sendEvent("onCallStateChanged", payload) } catch (_: Throwable) {}
      }
    }

    AsyncFunction("stopCallStateMonitor") {
      FlowCallStateHelper.stopMonitor()
      return@AsyncFunction true
    }
  }
}
