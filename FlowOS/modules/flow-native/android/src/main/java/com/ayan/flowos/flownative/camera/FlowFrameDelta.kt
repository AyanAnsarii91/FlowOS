package com.ayan.flowos.flownative.camera

import android.graphics.Bitmap

/**
 * Ultra-fast downsampled luma hash for dropping static duplicate frames natively
 * before JPEG compression & JS bridge emission.
 */
object FlowFrameDelta {
  fun computeLumaHash(bmp: Bitmap): Long {
    val w = bmp.width
    val h = bmp.height
    if (w <= 0 || h <= 0) return 0L
    var hash = 1125899906842597L
    val cols = 8
    val rows = 8
    val stepX = (w / cols).coerceAtLeast(1)
    val stepY = (h / rows).coerceAtLeast(1)
    var y = stepY / 2
    while (y < h) {
      var x = stepX / 2
      while (x < w) {
        val px = bmp.getPixel(x, y)
        val luma = (((px shr 16) and 0xff) * 30 + ((px shr 8) and 0xff) * 59 + (px and 0xff) * 11) / 100
        // Quantize to 16 levels so tiny sensor noise doesn't defeat dedupe
        hash = 31L * hash + (luma shr 4).toLong()
        x += stepX
      }
      y += stepY
    }
    return hash
  }
}
