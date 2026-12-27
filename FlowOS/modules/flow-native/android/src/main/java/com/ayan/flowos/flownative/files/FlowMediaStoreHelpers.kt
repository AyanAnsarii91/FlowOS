package com.ayan.flowos.flownative.files

import android.app.Activity
import android.content.Context
import android.content.IntentSender
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import android.util.Size
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/**
 * Low-RAM MediaStore thumbnail generator & Android 11+ (API 30+) Scoped Storage
 * consent Intent launchers extracted from FlowMediaStoreModule.kt (< 500L cap).
 */
object FlowMediaStoreHelpers {
  const val REQ_CODE_TRASH = 44101
  const val REQ_CODE_DELETE = 44102
  const val REQ_CODE_WRITE = 44103

  fun getThumbnailBase64(context: Context, uriStr: String, maxPx: Int = 288, quality: Int = 50): Map<String, Any?> {
    val clean = uriStr.trim()
    if (clean.isEmpty()) return mapOf("ok" to false, "reason" to "empty_uri")
    val safePx = maxPx.coerceIn(64, 512)
    val safeQuality = quality.coerceIn(25, 90)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      return mapOf("ok" to false, "reason" to "api_below_29")
    }
    var thumb: Bitmap? = null
    var scaled: Bitmap? = null
    return try {
      val uri = Uri.parse(clean)
      thumb = context.contentResolver.loadThumbnail(uri, Size(safePx, safePx), null)
      val maxDim = maxOf(thumb.width, thumb.height)
      scaled = if (maxDim > safePx) {
        val ratio = safePx.toFloat() / maxDim.toFloat()
        Bitmap.createScaledBitmap(
          thumb,
          (thumb.width * ratio).roundToInt().coerceAtLeast(1),
          (thumb.height * ratio).roundToInt().coerceAtLeast(1),
          true
        )
      } else thumb
      val out = ByteArrayOutputStream()
      scaled.compress(Bitmap.CompressFormat.JPEG, safeQuality, out)
      val bytes = out.toByteArray()
      mapOf(
        "ok" to true,
        "base64" to Base64.encodeToString(bytes, Base64.NO_WRAP),
        "width" to scaled.width,
        "height" to scaled.height,
        "bytes" to bytes.size
      )
    } catch (err: Throwable) {
      mapOf("ok" to false, "reason" to (err.message ?: "thumbnail_error"))
    } finally {
      if (scaled != null && scaled !== thumb) scaled.recycle()
      thumb?.recycle()
    }
  }

  /**
   * Launches Android 11+ system consent sheet for Trash / Delete / Write on MediaStore URIs.
   * Never crashes when Activity is null (e.g. background FGS call).
   */
  fun launchConsentRequest(
    activity: Activity?,
    context: Context,
    rawUris: List<String>,
    mode: String
  ): Map<String, Any?> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      return mapOf("ok" to false, "reason" to "api_below_30")
    }
    if (activity == null) {
      return mapOf("ok" to false, "reason" to "no_foreground_activity")
    }
    val uris = rawUris.mapNotNull { s ->
      val clean = s.trim()
      if (clean.isEmpty()) null else try { Uri.parse(clean) } catch (_: Throwable) { null }
    }
    if (uris.isEmpty()) {
      return mapOf("ok" to false, "reason" to "empty_uris")
    }
    return try {
      val (pendingIntent, reqCode) = when (mode) {
        "trash" -> MediaStore.createTrashRequest(context.contentResolver, uris, true) to REQ_CODE_TRASH
        "delete" -> MediaStore.createDeleteRequest(context.contentResolver, uris) to REQ_CODE_DELETE
        "write" -> MediaStore.createWriteRequest(context.contentResolver, uris) to REQ_CODE_WRITE
        else -> return mapOf("ok" to false, "reason" to "unknown_mode")
      }
      activity.startIntentSenderForResult(
        pendingIntent.intentSender,
        reqCode,
        null,
        0,
        0,
        0
      )
      mapOf("ok" to true, "launched" to true, "mode" to mode, "count" to uris.size, "requestCode" to reqCode)
    } catch (err: IntentSender.SendIntentException) {
      mapOf("ok" to false, "reason" to (err.message ?: "intent_sender_failed"))
    } catch (err: Throwable) {
      mapOf("ok" to false, "reason" to (err.message ?: "consent_request_failed"))
    }
  }
}
