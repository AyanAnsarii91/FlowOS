package com.ayan.flowos.flownative.clipboard

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Clipboard watcher module with change events plus read/write helpers.
 * Uses Name("FlowClipboardWatch") to avoid colliding with device/FlowClipboardModule.kt ("FlowClipboard").
 */
class FlowClipboardModule : Module() {
  private var clipboardManager: ClipboardManager? = null
  private var watching = false

  private val clipListener = ClipboardManager.OnPrimaryClipChangedListener {
    val context = appContext.reactContext ?: return@OnPrimaryClipChangedListener
    try {
      val text = readPrimaryText(context)
      sendEvent("onClipboardChange", mapOf("text" to text, "length" to text.length))
    } catch (_: Throwable) {
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowClipboardWatch")
    Events("onClipboardChange")

    AsyncFunction("getClipboardText") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "text" to "", "reason" to "no_context")
      return@AsyncFunction try {
        val text = readPrimaryText(context)
        mapOf("ok" to true, "text" to text, "length" to text.length)
      } catch (err: Throwable) {
        mapOf("ok" to false, "text" to "", "reason" to (err.message ?: "clipboard_read_error"))
      }
    }

    AsyncFunction("setClipboardText") { text: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("FlowOS", text))
        mapOf("ok" to true)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "clipboard_write_error"))
      }
    }

    AsyncFunction("startClipboardWatch") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      if (watching) return@AsyncFunction mapOf("ok" to true, "alreadyWatching" to true)
      return@AsyncFunction try {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboardManager = cm
        cm.addPrimaryClipChangedListener(clipListener)
        watching = true
        mapOf("ok" to true)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "clipboard_watch_error"))
      }
    }

    AsyncFunction("stopClipboardWatch") {
      stopInternal()
      mapOf("ok" to true)
    }

    OnDestroy { stopInternal() }
  }

  private fun readPrimaryText(context: Context): String {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    val clip = cm.primaryClip ?: return ""
    if (clip.itemCount == 0) return ""
    return clip.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
  }

  private fun stopInternal() {
    if (!watching) return
    try { clipboardManager?.removePrimaryClipChangedListener(clipListener) } catch (_: Throwable) {}
    watching = false
  }
}
