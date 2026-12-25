package com.ayan.flowos.flownative.device

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Universal Android Share Sheet launcher for plain text.
 */
class FlowShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowShare")

    AsyncFunction("shareText") { text: String, title: String? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      try {
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_TEXT, text)
        }
        val chooser = Intent.createChooser(
          sendIntent,
          title?.trim().takeUnless { it.isNullOrEmpty() } ?: "Share via"
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(chooser)
        return@AsyncFunction mapOf("ok" to true)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "reason" to (err.message ?: "share_error"))
      }
    }
  }
}
