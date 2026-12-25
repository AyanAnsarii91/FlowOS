package com.ayan.flowos.flownative.security

import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Native biometric confirmation gate for risky actions using Android framework
 * BiometricPrompt (API 28+ — zero extra Gradle dependencies).
 */
class FlowBiometricModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowBiometric")

    AsyncFunction("canAuthenticate") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "available" to false, "status" to "no_context")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        return@AsyncFunction mapOf("ok" to true, "available" to (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P), "status" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) "api_28" else "api_too_low")
      }
      return@AsyncFunction try {
        val bm = context.getSystemService(Context.BIOMETRIC_SERVICE) as BiometricManager
        val code = bm.canAuthenticate()
        val status = when (code) {
          BiometricManager.BIOMETRIC_SUCCESS -> "success"
          BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "no_hardware"
          BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "hw_unavailable"
          BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none_enrolled"
          else -> "unavailable"
        }
        mapOf("ok" to true, "available" to (code == BiometricManager.BIOMETRIC_SUCCESS), "status" to status)
      } catch (err: Throwable) {
        mapOf("ok" to false, "available" to false, "status" to (err.message ?: "error"))
      }
    }

    AsyncFunction("authenticate") { title: String?, subtitle: String?, promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
        promise.resolve(mapOf("ok" to false, "reason" to "api_below_28"))
        return@AsyncFunction null
      }
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(mapOf("ok" to false, "reason" to "no_activity"))
        return@AsyncFunction null
      }

      activity.runOnUiThread {
        try {
          val executor = ContextCompat.getMainExecutor(activity)
          val builder = BiometricPrompt.Builder(activity)
            .setTitle(title?.takeIf { it.isNotBlank() } ?: "Confirm Action")
            .setNegativeButton("Cancel", executor) { _, _ ->
              promise.resolve(mapOf("ok" to false, "reason" to "cancelled"))
            }
          if (!subtitle.isNullOrBlank()) builder.setSubtitle(subtitle)

          val prompt = builder.build()
          prompt.authenticate(
            CancellationSignal(),
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
              override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
                promise.resolve(mapOf("ok" to true, "authenticated" to true))
              }
              override fun onAuthenticationFailed() {
                // Keep dialog open for retry
              }
              override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
                promise.resolve(mapOf("ok" to false, "reason" to (errString?.toString() ?: "error_$errorCode")))
              }
            }
          )
        } catch (err: Throwable) {
          promise.resolve(mapOf("ok" to false, "reason" to (err.message ?: "biometric_error")))
        }
      }
      null
    }
  }
}
