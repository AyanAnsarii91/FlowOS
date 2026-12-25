package com.ayan.flowos.flownative.shortcuts

import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Registers dynamic Android app-icon long-press shortcuts (API 25+).
 */
class FlowShortcutsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowShortcuts")

    AsyncFunction("setupDefaultShortcuts") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_25")
      }
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val sm = context.getSystemService(ShortcutManager::class.java)
          ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_shortcut_manager")
        val specs = listOf(
          Triple("live_screen", "Live Screen", "flowos://live-screen"),
          Triple("camera_vision", "Camera Vision", "flowos://camera"),
          Triple("offline_mode", "Offline Mode", "flowos://offline")
        )
        val shortcuts = specs.map { (id, label, uri) ->
          val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
            `package` = context.packageName
          }
          ShortcutInfo.Builder(context, id)
            .setShortLabel(label)
            .setLongLabel(label)
            .setIcon(Icon.createWithResource(context, android.R.drawable.ic_menu_compass))
            .setIntent(intent)
            .build()
        }
        sm.dynamicShortcuts = shortcuts
        mapOf("ok" to true, "count" to shortcuts.size)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "shortcuts_error"))
      }
    }

    AsyncFunction("clearShortcuts") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "api_below_25")
      }
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val sm = context.getSystemService(ShortcutManager::class.java)
        sm?.removeAllDynamicShortcuts()
        mapOf("ok" to true)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "clear_shortcuts_error"))
      }
    }
  }
}
