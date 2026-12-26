package com.ayan.flowos.flownative.camera

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Exposes FlowCameraPreviewView to React Native for zero-lag GPU live camera preview.
 */
class FlowCameraPreviewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowCameraPreview")

    View(FlowCameraPreviewView::class) {
      Prop("facing") { view: FlowCameraPreviewView, facing: String? ->
        view.setFacing(facing)
      }
      Prop("active") { view: FlowCameraPreviewView, active: Boolean? ->
        view.setActive(active ?: false)
      }
    }
  }
}
