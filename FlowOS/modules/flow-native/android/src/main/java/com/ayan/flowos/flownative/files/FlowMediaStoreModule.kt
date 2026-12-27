package com.ayan.flowos.flownative.files

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream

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

  private fun sanitizeFileName(raw: String?): String {
    val base = raw.orEmpty().substringAfterLast('/').substringAfterLast('\\').trim()
    val replaced = base.replace(Regex("[^a-zA-Z0-9._-]"), "_").trimStart('.')
    val fallback = "palmshare_${System.currentTimeMillis()}"
    if (replaced.isEmpty()) return fallback
    if (replaced.length <= 120) return replaced
    val dot = replaced.lastIndexOf('.')
    return if (dot > 0 && replaced.length - dot <= 16) {
      val ext = replaced.substring(dot)
      replaced.substring(0, 120 - ext.length) + ext
    } else replaced.substring(0, 120)
  }

  private fun sanitizeSubfolder(raw: String?): String {
    val cleaned = raw.orEmpty()
      .split('/')
      .map { it.trim().replace(Regex("[^a-zA-Z0-9._ -]"), "_") }
      .filter { it.isNotEmpty() && it != "." && it != ".." }
      .joinToString("/")
    return cleaned.ifEmpty { "PalmShare" }
  }

  private fun uniqueLegacyFile(dir: File, fileName: String): File {
    val direct = File(dir, fileName)
    if (!direct.exists()) return direct
    val dot = fileName.lastIndexOf('.')
    val stem = if (dot > 0) fileName.substring(0, dot) else fileName
    val ext = if (dot > 0) fileName.substring(dot) else ""
    var idx = 1
    while (idx < 1000) {
      val candidate = File(dir, "$stem ($idx)$ext")
      if (!candidate.exists()) return candidate
      idx++
    }
    return File(dir, "${stem}_${System.currentTimeMillis()}$ext")
  }

  private fun guessMimeFromName(fileName: String): String {
    val ext = fileName.substringAfterLast('.', "").lowercase()
    return if (ext.isNotEmpty()) {
      MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    } else "application/octet-stream"
  }

  private fun copyStream64(src: InputStream, dst: OutputStream): Long {
    val buf = ByteArray(256 * 1024)
    var total = 0L
    while (true) {
      val read = src.read(buf)
      if (read < 0) break
      dst.write(buf, 0, read)
      total += read.toLong()
    }
    dst.flush()
    return total
  }

  private fun isNearbyTempPath(path: String): Boolean {
    val norm = path.replace('\\', '/').lowercase()
    return norm.contains("/download/nearby/") ||
      norm.contains("/downloads/nearby/") ||
      norm.contains("/nearby/received/")
  }

  private fun tryDeleteVerifiedSource(
    context: Context,
    sourceUriStr: String,
    isContentUri: Boolean,
    localSourceFile: File?,
    destUriStr: String,
    destCanonicalPath: String?,
    deleteSourceIfCache: Boolean,
    deleteSourceIfNearbyTemp: Boolean,
    verified: Boolean
  ): Pair<Boolean, String> {
    if (!deleteSourceIfCache && !deleteSourceIfNearbyTemp) return false to "not_requested"
    if (!verified) return false to "size_verification_failed"
    if (sourceUriStr == destUriStr) return false to "source_equals_dest"

    if (!isContentUri && localSourceFile != null) {
      return try {
        val canonSrc = localSourceFile.canonicalPath
        if (destCanonicalPath != null && canonSrc == destCanonicalPath) return false to "source_equals_dest"
        val cachePrefix = context.cacheDir.canonicalPath + File.separator
        val allowedCache = deleteSourceIfCache && canonSrc.startsWith(cachePrefix)
        val allowedNearby = deleteSourceIfNearbyTemp && isNearbyTempPath(canonSrc)
        if (!allowedCache && !allowedNearby) return false to "not_temp_location"
        if (!localSourceFile.exists()) return false to "already_missing"
        if (localSourceFile.delete()) true to (if (allowedNearby) "deleted_nearby_temp" else "deleted_cache")
        else false to "delete_returned_false"
      } catch (err: Throwable) {
        false to (err.message ?: "delete_error")
      }
    }

    if (!deleteSourceIfNearbyTemp) return false to "not_nearby_temp_location"
    return try {
      val srcUri = Uri.parse(sourceUriStr)
      val resolver = context.contentResolver
      var relPath = ""
      var dataPath = ""
      val cols = mutableListOf<String>()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) cols.add(MediaStore.MediaColumns.RELATIVE_PATH)
      @Suppress("DEPRECATION") cols.add(MediaStore.MediaColumns.DATA)
      resolver.query(srcUri, cols.toTypedArray(), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val rIdx = c.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH)
            if (rIdx >= 0) relPath = c.getString(rIdx).orEmpty()
          }
          @Suppress("DEPRECATION")
          val dIdx = c.getColumnIndex(MediaStore.MediaColumns.DATA)
          if (dIdx >= 0) dataPath = c.getString(dIdx).orEmpty()
        }
      }
      val normRel = relPath.replace('\\', '/').trimStart('/').lowercase()
      val isNearbyContent = normRel.startsWith("download/nearby") ||
        normRel.startsWith("downloads/nearby") ||
        (dataPath.isNotEmpty() && isNearbyTempPath(dataPath))
      if (!isNearbyContent) return false to "not_nearby_temp_location"
      val rows = try { resolver.delete(srcUri, null, null) } catch (_: Throwable) { 0 }
      if (rows > 0) return true to "deleted_nearby_temp"
      if (dataPath.isNotEmpty() && isNearbyTempPath(dataPath)) {
        val f = File(dataPath)
        if (destCanonicalPath != null && f.canonicalPath == destCanonicalPath) return false to "source_equals_dest"
        if (f.exists() && f.delete()) return true to "deleted_nearby_temp_file"
      }
      false to "delete_returned_zero"
    } catch (err: Throwable) {
      false to (err.message ?: "delete_content_error")
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowMediaStore")

    AsyncFunction("queryMedia") { opts: Map<String, Any?>? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "items" to emptyList<Map<String, Any?>>(), "reason" to "no_context")
      val kind = (opts?.get("kind") as? String) ?: "image"
      val query = ((opts?.get("query") as? String) ?: "").trim().lowercase()
      val folderFilter = ((opts?.get("folder") as? String) ?: "").trim().trim('/')
      val sinceMs = (opts?.get("sinceMs") as? Number)?.toLong()?.takeIf { it > 0L }
      val sortBy = ((opts?.get("sortBy") as? String) ?: "date_desc").trim().lowercase()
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
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        proj.add(MediaStore.MediaColumns.DATE_TAKEN)
        proj.add(MediaStore.MediaColumns.IS_PENDING)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        proj.add(MediaStore.MediaColumns.IS_TRASHED)
      }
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

      val clauses = mutableListOf<String>()
      val argsList = mutableListOf<String>()
      if (query.isNotEmpty()) {
        clauses.add("${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?")
        argsList.add("%$query%")
      }
      if (folderFilter.isNotEmpty()) {
        clauses.add("$pathCol LIKE ?")
        argsList.add("%$folderFilter%")
      }
      if (sinceMs != null) {
        clauses.add("${MediaStore.MediaColumns.DATE_MODIFIED} >= ?")
        argsList.add((sinceMs / 1000L).toString())
      }
      val selection = if (clauses.isNotEmpty()) clauses.joinToString(" AND ") else null
      val selArgs = if (argsList.isNotEmpty()) argsList.toTypedArray() else null
      val sortOrder = when (sortBy) {
        "date_asc" -> "${MediaStore.MediaColumns.DATE_MODIFIED} ASC"
        "size_desc" -> "${MediaStore.MediaColumns.SIZE} DESC"
        "name_asc" -> "${MediaStore.MediaColumns.DISPLAY_NAME} ASC"
        else -> "${MediaStore.MediaColumns.DATE_MODIFIED} DESC"
      }

      return@AsyncFunction try {
        val items = mutableListOf<Map<String, Any?>>()
        context.contentResolver.query(
          collection,
          proj.toTypedArray(),
          selection,
          selArgs,
          sortOrder
        )?.use { c ->
          val idIdx = c.getColumnIndex(MediaStore.MediaColumns._ID)
          val nameIdx = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
          val sizeIdx = c.getColumnIndex(MediaStore.MediaColumns.SIZE)
          val mimeIdx = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE)
          val dateIdx = c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED)
          val takenIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) c.getColumnIndex(MediaStore.MediaColumns.DATE_TAKEN) else -1
          val pendingIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) c.getColumnIndex(MediaStore.MediaColumns.IS_PENDING) else -1
          val trashedIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) c.getColumnIndex(MediaStore.MediaColumns.IS_TRASHED) else -1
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
                "dateTaken" to (if (takenIdx >= 0 && !c.isNull(takenIdx)) c.getLong(takenIdx) else 0L),
                "isPending" to (pendingIdx >= 0 && c.getInt(pendingIdx) == 1),
                "isTrashed" to (trashedIdx >= 0 && c.getInt(trashedIdx) == 1),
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

    AsyncFunction("getThumbnailBase64") { uriStr: String, maxPx: Int?, quality: Int? ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction FlowMediaStoreHelpers.getThumbnailBase64(context, uriStr, maxPx ?: 288, quality ?: 50)
    }

    AsyncFunction("requestMediaTrash") { uris: List<String> ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction FlowMediaStoreHelpers.launchConsentRequest(appContext.currentActivity, context, uris, "trash")
    }

    AsyncFunction("requestMediaDelete") { uris: List<String> ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction FlowMediaStoreHelpers.launchConsentRequest(appContext.currentActivity, context, uris, "delete")
    }

    AsyncFunction("requestMediaWrite") { uris: List<String> ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction FlowMediaStoreHelpers.launchConsentRequest(appContext.currentActivity, context, uris, "write")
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

    AsyncFunction("saveFileUriToDownloads") { opts: Map<String, Any?> ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val sourceUriStr = (opts["sourceUri"] as? String)?.trim().orEmpty()
      if (sourceUriStr.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_source_uri")
      val subfolder = sanitizeSubfolder(opts["subfolder"] as? String)
      val deleteSourceIfCache = (opts["deleteSourceIfCache"] as? Boolean) ?: false
      val deleteSourceAfterVerify = (opts["deleteSourceAfterVerify"] as? Boolean) ?: false
      val deleteSourceIfNearbyTemp = ((opts["deleteSourceIfNearbyTemp"] as? Boolean) ?: false) || deleteSourceAfterVerify
      val explicitExpected = (opts["expectedSizeBytes"] as? Number)?.toLong()?.takeIf { it >= 0L } ?: -1L
      val isContentUri = sourceUriStr.startsWith("content://")
      val localSourceFile = if (!isContentUri) File(sourceUriStr.removePrefix("file://")) else null
      val resolver = context.contentResolver

      var rawName = (opts["fileName"] as? String)?.trim().orEmpty()
      var resolvedMime = (opts["mimeType"] as? String)?.trim().orEmpty()
      var sourceSize = -1L
      if (isContentUri) {
        val srcUri = Uri.parse(sourceUriStr)
        if (resolvedMime.isEmpty()) resolvedMime = resolver.getType(srcUri).orEmpty()
        try {
          resolver.query(srcUri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
              if (rawName.isEmpty()) rawName = c.getString(0).orEmpty()
              if (!c.isNull(1)) sourceSize = c.getLong(1)
            }
          }
        } catch (_: Throwable) {}
      } else {
        if (rawName.isEmpty()) rawName = localSourceFile?.name.orEmpty()
        if (localSourceFile != null && localSourceFile.exists()) sourceSize = localSourceFile.length()
      }
      val expectedSizeBytes: Long = if (explicitExpected >= 0L) explicitExpected else sourceSize
      val cleanName = sanitizeFileName(rawName)
      if (resolvedMime.isEmpty()) resolvedMime = guessMimeFromName(cleanName)
      val relFolder = "${Environment.DIRECTORY_DOWNLOADS}/$subfolder"

      val openInput = {
        if (isContentUri) resolver.openInputStream(Uri.parse(sourceUriStr))
        else if (localSourceFile != null && localSourceFile.exists()) FileInputStream(localSourceFile)
        else null
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, cleanName)
          put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime)
          put(MediaStore.MediaColumns.RELATIVE_PATH, relFolder)
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        var destUri: Uri? = null
        return@AsyncFunction try {
          val input = openInput() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "source_unreadable")
          val insertedUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: run {
              try { input.close() } catch (_: Throwable) {}
              return@AsyncFunction mapOf("ok" to false, "reason" to "insert_failed")
            }
          destUri = insertedUri
          val copiedBytes: Long = input.use { src ->
            resolver.openOutputStream(insertedUri)?.use { dst -> copyStream64(src, dst) }
              ?: throw IllegalStateException("output_stream_null")
          }
          val updatedRows = resolver.update(insertedUri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
          var actualName = cleanName
          var destSize = -1L
          try {
            resolver.query(insertedUri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE), null, null, null)?.use { c ->
              if (c.moveToFirst()) {
                c.getString(0)?.takeIf { it.isNotBlank() }?.let { actualName = it }
                if (!c.isNull(1)) destSize = c.getLong(1)
              }
            }
          } catch (_: Throwable) {}
          val expectedMatches = expectedSizeBytes >= 0L && copiedBytes == expectedSizeBytes
          val destMatches = destSize <= 0L || destSize == copiedBytes
          val verified = updatedRows > 0 && expectedMatches && destMatches && (copiedBytes > 0L || expectedSizeBytes == 0L)
          val (sourceDeleted, sourceDeleteReason) = tryDeleteVerifiedSource(
            context, sourceUriStr, isContentUri, localSourceFile, insertedUri.toString(), null,
            deleteSourceIfCache, deleteSourceIfNearbyTemp, verified
          )
          mapOf(
            "ok" to true,
            "uri" to insertedUri.toString(),
            "displayName" to actualName,
            "fileName" to actualName,
            "sizeBytes" to copiedBytes,
            "expectedSizeBytes" to expectedSizeBytes,
            "verifiedBytes" to verified,
            "sourceDeleted" to sourceDeleted,
            "sourceDeleteReason" to sourceDeleteReason,
            "mimeType" to resolvedMime,
            "subfolder" to subfolder,
            "folder" to relFolder
          )
        } catch (err: Throwable) {
          destUri?.let { u -> try { resolver.delete(u, null, null) } catch (_: Throwable) {} }
          mapOf("ok" to false, "reason" to (err.message ?: "save_download_error"))
        }
      } else {
        var targetFile: File? = null
        return@AsyncFunction try {
          val input = openInput() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "source_unreadable")
          @Suppress("DEPRECATION")
          val downloadsDir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), subfolder)
          if (!downloadsDir.exists() && !downloadsDir.mkdirs()) {
            try { input.close() } catch (_: Throwable) {}
            return@AsyncFunction mapOf("ok" to false, "reason" to "mkdirs_failed")
          }
          val outFile = uniqueLegacyFile(downloadsDir, cleanName)
          targetFile = outFile
          val copiedBytes: Long = input.use { src -> FileOutputStream(outFile).use { dst -> copyStream64(src, dst) } }
          try { MediaScannerConnection.scanFile(context, arrayOf(outFile.absolutePath), arrayOf(resolvedMime), null) } catch (_: Throwable) {}
          val verified = outFile.exists() && outFile.length() == copiedBytes && expectedSizeBytes >= 0L && copiedBytes == expectedSizeBytes
          val (sourceDeleted, sourceDeleteReason) = tryDeleteVerifiedSource(
            context, sourceUriStr, isContentUri, localSourceFile, Uri.fromFile(outFile).toString(), outFile.canonicalPath,
            deleteSourceIfCache, deleteSourceIfNearbyTemp, verified
          )
          mapOf(
            "ok" to true,
            "uri" to Uri.fromFile(outFile).toString(),
            "displayName" to outFile.name,
            "fileName" to outFile.name,
            "sizeBytes" to copiedBytes,
            "expectedSizeBytes" to expectedSizeBytes,
            "verifiedBytes" to verified,
            "sourceDeleted" to sourceDeleted,
            "sourceDeleteReason" to sourceDeleteReason,
            "mimeType" to resolvedMime,
            "subfolder" to subfolder,
            "folder" to relFolder
          )
        } catch (err: Throwable) {
          try { targetFile?.delete() } catch (_: Throwable) {}
          mapOf("ok" to false, "reason" to (err.message ?: "save_download_error"))
        }
      }
    }
  }
}
