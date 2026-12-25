package com.ayan.flowos.flownative.device
import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlowSystemModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowSystem")

    AsyncFunction("openDialer") { number: String, autoCall: Boolean ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val hasCallPerm = ContextCompat.checkSelfPermission(
          context,
          Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED

        val action = if (autoCall && hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val cleanNumber = number.trim()
        val intent = Intent(action, Uri.parse("tel:$cleanNumber")).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("openInternetPanel") {
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          Settings.Panel.ACTION_INTERNET_CONNECTIVITY
        } else {
          Settings.ACTION_WIRELESS_SETTINGS
        }
        val intent = Intent(action).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("openSmsComposer") { number: String, text: String ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${number.trim()}")).apply {
          putExtra("sms_body", text)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("shareText") { text: String ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction false
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_TEXT, text)
        }
        val chooser = Intent.createChooser(sendIntent, "Share via").apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(chooser)
        return@AsyncFunction true
      } catch (_: Throwable) {
        return@AsyncFunction false
      }
    }

    AsyncFunction("isIgnoringBatteryOptimizations") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "ignoring" to false)
      return@AsyncFunction try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
          mapOf("ok" to true, "ignoring" to pm.isIgnoringBatteryOptimizations(context.packageName))
        } else {
          mapOf("ok" to true, "ignoring" to true)
        }
      } catch (_: Throwable) {
        mapOf("ok" to false, "ignoring" to false)
      }
    }

    AsyncFunction("requestIgnoreBatteryOptimizations") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction try {
        val intent = Intent(
          Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
          Uri.parse("package:${context.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        try {
          val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(fallback)
          true
        } catch (_: Throwable) {
          false
        }
      }
    }
  }
}
