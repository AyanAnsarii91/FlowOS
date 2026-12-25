package com.ayan.flowos.flownative.files

import android.graphics.Color
import android.graphics.pdf.PdfDocument
import android.os.Build
import android.os.Environment
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

/**
 * Built-in Android PdfDocument generator (zero third-party libraries).
 * Renders text onto clean A4 pages (595x842 pt) with automatic multi-page pagination.
 */
class FlowPdfModule : Module() {
  private fun resolveOutputDir(folder: String?): File {
    val clean = folder?.trim().orEmpty()
    if (clean.isEmpty()) {
      return File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "FlowOS")
    }
    if (clean.startsWith("/")) return File(clean)
    val first = clean.substringBefore("/").lowercase()
    val shortcut = when (first) {
      "downloads", "download" -> Environment.DIRECTORY_DOWNLOADS
      "documents", "document" -> Environment.DIRECTORY_DOCUMENTS
      "pictures", "picture" -> Environment.DIRECTORY_PICTURES
      else -> null
    }
    return if (shortcut != null) {
      val rest = clean.substringAfter("/", "")
      val dir = Environment.getExternalStoragePublicDirectory(shortcut)
      if (rest.isEmpty()) dir else File(dir, rest)
    } else {
      File(Environment.getExternalStorageDirectory(), clean)
    }
  }

  private fun sanitizeFileName(raw: String?): String {
    val base = raw?.trim().orEmpty()
      .replace(Regex("[^a-zA-Z0-9._\\- ]"), "_")
      .trim()
      .ifEmpty { "FlowOS_${System.currentTimeMillis()}" }
    return if (base.lowercase().endsWith(".pdf")) base else "$base.pdf"
  }

  private fun buildLayout(text: String, paint: TextPaint, width: Int): StaticLayout =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
        .setAlignment(Layout.Alignment.ALIGN_NORMAL)
        .setLineSpacing(2f, 1.18f)
        .setIncludePad(false)
        .build()
    } else {
      @Suppress("DEPRECATION")
      StaticLayout(text, paint, width, Layout.Alignment.ALIGN_NORMAL, 1.18f, 2f, false)
    }

  override fun definition() = ModuleDefinition {
    Name("FlowPdf")

    AsyncFunction("createPdfFromText") { text: String, fileName: String?, folder: String? ->
      val content = text.trim()
      if (content.isEmpty()) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "empty_text")
      }

      val pageWidth = 595
      val pageHeight = 842
      val margin = 40
      val usableWidth = pageWidth - margin * 2
      val usableHeight = pageHeight - margin * 2

      val paint = TextPaint().apply {
        isAntiAlias = true
        color = Color.parseColor("#0F172A")
        textSize = 12f
      }

      val doc = PdfDocument()
      return@AsyncFunction try {
        val fullLayout = buildLayout(content, paint, usableWidth)
        val totalLines = fullLayout.lineCount
        var startLine = 0
        var pageNum = 1

        while (startLine < totalLines) {
          val pageStartY = fullLayout.getLineTop(startLine)
          var endLine = startLine
          while (endLine < totalLines && (fullLayout.getLineBottom(endLine) - pageStartY) <= usableHeight) {
            endLine += 1
          }
          if (endLine == startLine) endLine += 1

          val pageInfo = PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNum).create()
          val page = doc.startPage(pageInfo)
          val canvas = page.canvas
          canvas.save()
          canvas.translate(margin.toFloat(), margin.toFloat())
          val sliceStart = fullLayout.getLineStart(startLine)
          val sliceEnd = fullLayout.getLineEnd(endLine - 1)
          val sliceText = content.substring(sliceStart.coerceIn(0, content.length), sliceEnd.coerceIn(0, content.length))
          buildLayout(sliceText, paint, usableWidth).draw(canvas)
          canvas.restore()
          doc.finishPage(page)

          startLine = endLine
          pageNum += 1
        }

        val outDir = resolveOutputDir(folder)
        if (!outDir.exists()) outDir.mkdirs()
        val safeName = sanitizeFileName(fileName)
        val outFile = File(outDir, safeName)
        FileOutputStream(outFile).use { fos -> doc.writeTo(fos) }

        mapOf(
          "ok" to true,
          "path" to outFile.absolutePath,
          "fileName" to safeName,
          "pageCount" to (pageNum - 1),
          "sizeBytes" to outFile.length()
        )
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "pdf_error"))
      } finally {
        try { doc.close() } catch (_: Throwable) {}
      }
    }
  }
}
