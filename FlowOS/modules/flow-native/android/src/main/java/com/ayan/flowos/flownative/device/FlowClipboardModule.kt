package com.ayan.flowos.flownative.device
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Lightweight Android Clipboard bridge (read/write primary plain text clip).
 */
class FlowClipboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowClipboard")

    AsyncFunction("getClipboardText") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "text" to "", "reason" to "no_context")
      try {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = cm.primaryClip
        if (clip == null || clip.itemCount == 0) {
          return@AsyncFunction mapOf("ok" to true, "text" to "")
        }
        val text = clip.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
        return@AsyncFunction mapOf("ok" to true, "text" to text)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "text" to "", "reason" to (err.message ?: "clipboard_read_error"))
      }
    }

    AsyncFunction("setClipboardText") { text: String, label: String? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = ClipData.newPlainText(label ?: "FlowOS", text)
        cm.setPrimaryClip(clip)
        return@AsyncFunction mapOf("ok" to true)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "clipboard_write_error"))
      }
    }
  }
}
