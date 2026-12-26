package com.ayan.flowos.flownative.files

import android.content.ContentUris
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android MediaStore query & gallery save helper (Android 10-16 scoped-storage safe).
 */
class FlowMediaStoreModule : Module() {
  private fun resolveCollection(kind: String): Uri = when (kind.trim().lowercase()) {
    "video", "videos" -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
    "audio", "music" -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    "download", "downloads" ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) MediaStore.Downloads.EXTERNAL_CONTENT_URI
      else MediaStore.Files.getContentUri("external")
    "file", "files", "all" -> MediaStore.Files.getContentUri("external")
    else -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
  }

  private fun resolveFolderPath(folder: String?, mimeType: String): String {
    val clean = folder?.trim()?.trim('/')
    if (!clean.isNullOrEmpty()) return clean
    return when {
      mimeType.startsWith("video/") -> "${Environment.DIRECTORY_MOVIES}/FlowOS"
      mimeType.startsWith("audio/") -> "${Environment.DIRECTORY_MUSIC}/FlowOS"
      mimeType.startsWith("image/") -> "${Environment.DIRECTORY_PICTURES}/FlowOS"
      else -> "${Environment.DIRECTORY_DOWNLOADS}/FlowOS"
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowMediaStore")

    AsyncFunction("queryMedia") { opts: Map<String, Any?>? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "items" to emptyList<Map<String, Any?>>(), "reason" to "no_context")
      val kind = (opts?.get("kind") as? String) ?: "image"
      val query = ((opts?.get("query") as? String) ?: "").trim().lowercase()
      val limit = ((opts?.get("limit") as? Number)?.toInt() ?: 25).coerceIn(1, 100)
      val collection = resolveCollection(kind)

      val proj = mutableListOf(
        MediaStore.MediaColumns._ID,
        MediaStore.MediaColumns.DISPLAY_NAME,
        MediaStore.MediaColumns.SIZE,
        MediaStore.MediaColumns.MIME_TYPE,
        MediaStore.MediaColumns.DATE_MODIFIED,
        MediaStore.MediaColumns.WIDTH,
        MediaStore.MediaColumns.HEIGHT
      )
      if (kind.startsWith("video") || kind.startsWith("audio")) {
        proj.add(MediaStore.MediaColumns.DURATION)
      }
      val pathCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        MediaStore.MediaColumns.RELATIVE_PATH
      } else {
        @Suppress("DEPRECATION")
        MediaStore.MediaColumns.DATA
      }
      proj.add(pathCol)

      val selection = if (query.isNotEmpty()) "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?" else null
      val selArgs = if (query.isNotEmpty()) arrayOf("%$query%") else null

      return@AsyncFunction try {
        val items = mutableListOf<Map<String, Any?>>()
        context.contentResolver.query(
          collection,
          proj.toTypedArray(),
          selection,
          selArgs,
          "${MediaStore.MediaColumns.DATE_MODIFIED} DESC"
        )?.use { c ->
          val idIdx = c.getColumnIndex(MediaStore.MediaColumns._ID)
          val nameIdx = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
          val sizeIdx = c.getColumnIndex(MediaStore.MediaColumns.SIZE)
          val mimeIdx = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE)
          val dateIdx = c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED)
          val wIdx = c.getColumnIndex(MediaStore.MediaColumns.WIDTH)
          val hIdx = c.getColumnIndex(MediaStore.MediaColumns.HEIGHT)
          val durIdx = c.getColumnIndex(MediaStore.MediaColumns.DURATION)
          val pathIdx = c.getColumnIndex(pathCol)

          while (c.moveToNext() && items.size < limit) {
            val id = if (idIdx >= 0) c.getLong(idIdx) else continue
            val uri = ContentUris.withAppendedId(collection, id).toString()
            items.add(
              mapOf(
                "id" to id,
                "uri" to uri,
                "displayName" to (if (nameIdx >= 0) c.getString(nameIdx).orEmpty() else ""),
                "path" to (if (pathIdx >= 0) c.getString(pathIdx).orEmpty() else ""),
                "sizeBytes" to (if (sizeIdx >= 0) c.getLong(sizeIdx) else 0L),
                "mimeType" to (if (mimeIdx >= 0) c.getString(mimeIdx).orEmpty() else ""),
                "dateModified" to (if (dateIdx >= 0) c.getLong(dateIdx) * 1000L else 0L),
                "width" to (if (wIdx >= 0) c.getInt(wIdx) else 0),
                "height" to (if (hIdx >= 0) c.getInt(hIdx) else 0),
                "durationMs" to (if (durIdx >= 0) c.getLong(durIdx) else 0L)
              )
            )
          }
        }
        mapOf("ok" to true, "items" to items)
      } catch (err: Throwable) {
        mapOf("ok" to false, "items" to emptyList<Map<String, Any?>>(), "reason" to (err.message ?: "mediastore_query_error"))
      }
    }

    AsyncFunction("saveMediaToGallery") { opts: Map<String, Any?> ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val base64 = (opts["base64"] as? String)?.trim().orEmpty()
      val fileName = (opts["fileName"] as? String)?.trim()?.ifEmpty { "flowos_${System.currentTimeMillis()}.jpg" }
        ?: "flowos_${System.currentTimeMillis()}.jpg"
      val mimeType = (opts["mimeType"] as? String)?.trim()?.ifEmpty { "image/jpeg" } ?: "image/jpeg"
      val folder = resolveFolderPath(opts["folder"] as? String, mimeType)

      if (base64.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_base64")
      val kind = when {
        mimeType.startsWith("video/") -> "video"
        mimeType.startsWith("audio/") -> "audio"
        mimeType.startsWith("image/") -> "image"
        else -> "download"
      }
      val collection = resolveCollection(kind)
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
        put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
      }

      return@AsyncFunction try {
        val resolver = context.contentResolver
        val uri = resolver.insert(collection, values)
          ?: return@AsyncFunction mapOf("ok" to false, "reason" to "insert_failed")
        val bytes = Base64.decode(base64, Base64.DEFAULT)
        resolver.openOutputStream(uri)?.use { it.write(bytes) }
          ?: return@AsyncFunction mapOf("ok" to false, "reason" to "stream_null")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
          resolver.update(uri, done, null, null)
        }
        mapOf("ok" to true, "uri" to uri.toString(), "fileName" to fileName, "sizeBytes" to bytes.size.toLong())
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "save_media_error"))
      }
    }
  }
}
