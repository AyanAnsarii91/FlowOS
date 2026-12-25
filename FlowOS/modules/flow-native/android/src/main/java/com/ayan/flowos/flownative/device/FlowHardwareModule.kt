package com.ayan.flowos.flownative.device
import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.os.Build
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Lightweight hardware utility bridge: rear camera flashlight (torch) and screen keep-awake flag.
 */
class FlowHardwareModule : Module() {
  private fun findTorchCameraId(cm: CameraManager): String? {
    for (id in cm.cameraIdList) {
      val chars = cm.getCameraCharacteristics(id)
      val hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
      val facing = chars.get(CameraCharacteristics.LENS_FACING)
      if (hasFlash && facing == CameraCharacteristics.LENS_FACING_BACK) return id
    }
    return cm.cameraIdList.firstOrNull { id ->
      cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowHardware")

    AsyncFunction("setTorch") { enabled: Boolean ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
        return@AsyncFunction mapOf("ok" to false, "enabled" to false, "reason" to "api_too_low")
      }
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "enabled" to false, "reason" to "no_context")
      try {
        val cm = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val camId = findTorchCameraId(cm)
          ?: return@AsyncFunction mapOf("ok" to false, "enabled" to false, "reason" to "no_flash_available")
        cm.setTorchMode(camId, enabled)
        return@AsyncFunction mapOf("ok" to true, "enabled" to enabled)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "enabled" to false, "reason" to (err.message ?: "torch_error"))
      }
    }

    AsyncFunction("setKeepAwake") { enabled: Boolean ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction mapOf("ok" to false, "enabled" to false, "reason" to "no_activity")
      try {
        activity.runOnUiThread {
          if (enabled) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          }
        }
        return@AsyncFunction mapOf("ok" to true, "enabled" to enabled)
      } catch (err: Throwable) {
        return@AsyncFunction mapOf("ok" to false, "enabled" to false, "reason" to (err.message ?: "keep_awake_error"))
      }
    }
  }
}
