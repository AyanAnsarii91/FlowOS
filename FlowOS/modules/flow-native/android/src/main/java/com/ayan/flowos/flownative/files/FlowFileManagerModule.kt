package com.ayan.flowos.flownative.files

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.security.MessageDigest

/**
 * Background file manager module with Android 11+ All Files Access helpers,
 * shortcut path resolution (Downloads, Documents, Pictures, DCIM), and full CRUD.
 */
class FlowFileManagerModule : Module() {
  private fun resolvePath(raw: String?): File {
    val root = Environment.getExternalStorageDirectory()
    val clean = raw?.trim().orEmpty()
    if (clean.isEmpty()) return root
    if (clean.startsWith("/")) return File(clean)
    val first = clean.substringBefore("/").lowercase()
    val shortcut = when (first) {
      "downloads", "download" -> Environment.DIRECTORY_DOWNLOADS
      "documents", "document" -> Environment.DIRECTORY_DOCUMENTS
      "pictures", "picture" -> Environment.DIRECTORY_PICTURES
      "dcim" -> Environment.DIRECTORY_DCIM
      "music" -> Environment.DIRECTORY_MUSIC
      "movies" -> Environment.DIRECTORY_MOVIES
      else -> null
    }
    return if (shortcut != null) {
      val rest = clean.substringAfter("/", "")
      val dir = Environment.getExternalStoragePublicDirectory(shortcut)
      if (rest.isEmpty()) dir else File(dir, rest)
    } else {
      File(root, clean)
    }
  }

  private fun toItemMap(file: File): Map<String, Any> = mapOf(
    "name" to file.name,
    "path" to file.absolutePath,
    "isDirectory" to file.isDirectory,
    "sizeBytes" to (if (file.isFile) file.length() else 0L),
    "lastModified" to file.lastModified()
  )

  private fun searchRecursive(dir: File, query: String, maxResults: Int, depth: Int, out: MutableList<Map<String, Any>>) {
    if (depth > 5 || out.size >= maxResults || !dir.isDirectory) return
    val children = try { dir.listFiles() } catch (_: Throwable) { null } ?: return
    for (child in children) {
      if (out.size >= maxResults) break
      if (child.name.lowercase().contains(query)) out.add(toItemMap(child))
      if (child.isDirectory && !child.name.startsWith(".")) {
        searchRecursive(child, query, maxResults, depth + 1, out)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowFileManager")

    AsyncFunction("hasStoragePermission") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "granted" to false)
      val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
      } else {
        ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
      }
      return@AsyncFunction mapOf("ok" to true, "granted" to granted)
    }

    AsyncFunction("hasAllFilesAccess") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
      } else {
        ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
      }
    }

    AsyncFunction("openStoragePermissionSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      return@AsyncFunction try {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${context.packageName}"))
        } else {
          Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        }.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        try {
          val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
          context.startActivity(fallback)
          true
        } catch (_: Throwable) {
          false
        }
      }
    }

    AsyncFunction("listFiles") { path: String ->
      return@AsyncFunction try {
        val dir = resolvePath(path)
        if (!dir.exists() || !dir.isDirectory) {
          mapOf("ok" to false, "path" to dir.absolutePath, "items" to emptyList<Map<String, Any>>(), "reason" to "not_a_directory")
        } else {
          val items = dir.listFiles()?.map { toItemMap(it) }?.sortedWith(compareBy({ !(it["isDirectory"] as Boolean) }, { (it["name"] as String).lowercase() })) ?: emptyList()
          mapOf("ok" to true, "path" to dir.absolutePath, "items" to items)
        }
      } catch (err: Throwable) {
        mapOf("ok" to false, "items" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "list_error"))
      }
    }

    AsyncFunction("searchFiles") { query: String, path: String?, maxResults: Int? ->
      return@AsyncFunction try {
        val cleanQ = query.trim().lowercase()
        if (cleanQ.isEmpty()) return@AsyncFunction mapOf("ok" to false, "results" to emptyList<Map<String, Any>>(), "reason" to "empty_query")
        val root = resolvePath(path)
        val out = mutableListOf<Map<String, Any>>()
        searchRecursive(root, cleanQ, (maxResults ?: 30).coerceIn(1, 100), 0, out)
        mapOf("ok" to true, "results" to out)
      } catch (err: Throwable) {
        mapOf("ok" to false, "results" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "search_error"))
      }
    }

    AsyncFunction("createFolder") { path: String ->
      return@AsyncFunction try {
        val dir = resolvePath(path)
        val ok = dir.exists() || dir.mkdirs()
        if (ok) mapOf("ok" to true, "path" to dir.absolutePath) else mapOf("ok" to false, "reason" to "mkdir_failed")
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "mkdir_error"))
      }
    }

    AsyncFunction("createFile") { path: String, content: String? ->
      return@AsyncFunction try {
        val file = resolvePath(path)
        file.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val bytes = (content ?: "").toByteArray(Charsets.UTF_8)
        file.writeBytes(bytes)
        mapOf("ok" to true, "path" to file.absolutePath, "sizeBytes" to bytes.size.toLong())
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "write_error"))
      }
    }

    AsyncFunction("renameItem") { oldPath: String, newName: String ->
      return@AsyncFunction try {
        val src = resolvePath(oldPath)
        val cleanName = newName.trim().replace(Regex("[/\\\\]"), "_")
        if (!src.exists() || cleanName.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "invalid_source_or_name")
        val dest = File(src.parentFile, cleanName)
        if (src.renameTo(dest)) mapOf("ok" to true, "path" to dest.absolutePath) else mapOf("ok" to false, "reason" to "rename_failed")
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "rename_error"))
      }
    }

    AsyncFunction("copyItem") { sourcePath: String, destPath: String ->
      return@AsyncFunction try {
        val src = resolvePath(sourcePath)
        val dest = resolvePath(destPath)
        if (!src.exists()) return@AsyncFunction mapOf("ok" to false, "reason" to "source_missing")
        dest.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val ok = if (src.isDirectory) src.copyRecursively(dest, overwrite = true) else { src.copyTo(dest, overwrite = true); true }
        if (ok) mapOf("ok" to true, "path" to dest.absolutePath) else mapOf("ok" to false, "reason" to "copy_failed")
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "copy_error"))
      }
    }

    AsyncFunction("moveItem") { sourcePath: String, destPath: String ->
      return@AsyncFunction try {
        val src = resolvePath(sourcePath)
        val dest = resolvePath(destPath)
        if (!src.exists()) return@AsyncFunction mapOf("ok" to false, "reason" to "source_missing")
        dest.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val moved = src.renameTo(dest) || run {
          val copied = if (src.isDirectory) src.copyRecursively(dest, overwrite = true) else { src.copyTo(dest, overwrite = true); true }
          copied && src.deleteRecursively()
        }
        if (moved) mapOf("ok" to true, "path" to dest.absolutePath) else mapOf("ok" to false, "reason" to "move_failed")
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "move_error"))
      }
    }

    AsyncFunction("deleteItem") { path: String ->
      return@AsyncFunction try {
        val target = resolvePath(path)
        if (!target.exists()) return@AsyncFunction mapOf("ok" to false, "deleted" to false, "reason" to "not_found")
        val deleted = target.deleteRecursively()
        if (deleted) {
          appContext.reactContext?.let { ctx ->
            try { MediaScannerConnection.scanFile(ctx, arrayOf(target.absolutePath), null, null) } catch (_: Throwable) {}
          }
        }
        mapOf("ok" to deleted, "deleted" to deleted)
      } catch (err: Throwable) {
        mapOf("ok" to false, "deleted" to false, "reason" to (err.message ?: "delete_error"))
      }
    }

    AsyncFunction("readFile") { path: String, encoding: String? ->
      return@AsyncFunction try {
        val file = resolvePath(path)
        if (!file.exists() || !file.isFile) {
          mapOf("ok" to false, "content" to "", "reason" to "not_a_file")
        } else {
          val enc = encoding?.trim()?.lowercase() ?: "utf8"
          val content = if (enc == "base64") {
            Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
          } else {
            file.readText(Charsets.UTF_8)
          }
          mapOf("ok" to true, "path" to file.absolutePath, "encoding" to enc, "content" to content, "sizeBytes" to file.length())
        }
      } catch (err: Throwable) {
        mapOf("ok" to false, "content" to "", "reason" to (err.message ?: "read_error"))
      }
    }

    AsyncFunction("writeFileBase64") { path: String, base64: String ->
      return@AsyncFunction try {
        val file = resolvePath(path)
        file.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val bytes = Base64.decode(base64, Base64.DEFAULT)
        file.writeBytes(bytes)
        appContext.reactContext?.let { ctx ->
          try { MediaScannerConnection.scanFile(ctx, arrayOf(file.absolutePath), null, null) } catch (_: Throwable) {}
        }
        mapOf("ok" to true, "path" to file.absolutePath, "sizeBytes" to bytes.size.toLong())
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "write_base64_error"))
      }
    }

    AsyncFunction("stat") { path: String ->
      return@AsyncFunction try {
        val target = resolvePath(path)
        if (!target.exists()) mapOf("ok" to false, "exists" to false, "reason" to "not_found")
        else toItemMap(target) + mapOf("ok" to true, "exists" to true, "isFile" to target.isFile)
      } catch (err: Throwable) {
        mapOf("ok" to false, "exists" to false, "reason" to (err.message ?: "stat_error"))
      }
    }

    AsyncFunction("exists") { path: String ->
      return@AsyncFunction try { resolvePath(path).exists() } catch (_: Throwable) { false }
    }

    AsyncFunction("scanMedia") { path: String ->
      val context = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val target = resolvePath(path)
        MediaScannerConnection.scanFile(context, arrayOf(target.absolutePath), null, null)
        mapOf("ok" to true, "path" to target.absolutePath)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "scan_error"))
      }
    }

    /**
     * Streaming partial SHA-256 over file size + head + middle + tail chunks via RandomAccessFile.
     * Zero full-file RAM load even on multi-GB videos!
     */
    AsyncFunction("computePartialHash") { path: String, chunkBytes: Int? ->
      return@AsyncFunction try {
        val file = resolvePath(path)
        if (!file.exists() || !file.isFile) {
          return@AsyncFunction mapOf("ok" to false, "hash" to "", "reason" to "not_a_file")
        }
        val size = file.length()
        val chunk = (chunkBytes ?: 65536).coerceIn(4096, 262144)
        val md = MessageDigest.getInstance("SHA-256")
        md.update(ByteBuffer.allocate(8).putLong(size).array())
        val buf = ByteArray(chunk)
        RandomAccessFile(file, "r").use { raf ->
          val offsets = if (size <= chunk.toLong()) {
            listOf(0L)
          } else {
            val mid = ((size - chunk.toLong()) / 2L).coerceAtLeast(0L)
            val tail = (size - chunk.toLong()).coerceAtLeast(0L)
            listOf(0L, mid, tail).distinct()
          }
          for (off in offsets) {
            raf.seek(off)
            val n = raf.read(buf, 0, minOf(chunk.toLong(), size - off).toInt())
            if (n > 0) md.update(buf, 0, n)
          }
        }
        val hex = md.digest().joinToString("") { "%02x".format(it) }
        mapOf("ok" to true, "hash" to hex, "sizeBytes" to size, "chunkBytes" to chunk)
      } catch (err: Throwable) {
        mapOf("ok" to false, "hash" to "", "reason" to (err.message ?: "hash_error"))
      }
    }
  }
}
