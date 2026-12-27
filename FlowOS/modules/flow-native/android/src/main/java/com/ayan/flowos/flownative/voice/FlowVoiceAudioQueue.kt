package com.ayan.flowos.flownative.voice

import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.util.ArrayDeque

/**
 * Ordered MP3 chunk queue for FlowVoiceService so multi-chunk WS replies
 * ({ chunkIndex, totalChunks }) play completely without overwriting earlier chunks.
 */
class FlowVoiceAudioQueue(private val cacheDir: File) {
  data class Chunk(val base64: String, val index: Int, val total: Int, val file: File)

  private val lock = Any()
  private val queue = ArrayDeque<Chunk>()
  private var activeFile: File? = null
  private var activeTotal: Int = 1

  fun enqueue(b64: String, chunkIndex: Int, totalChunks: Int): Pair<Boolean, Chunk?> {
    val safeTotal = totalChunks.coerceAtLeast(1)
    val safeIdx = chunkIndex.coerceAtLeast(0)
    val isSingle = safeTotal <= 1
    val fName = if (isSingle) "flowos-ws-reply.mp3" else "flowos-ws-chunk-${safeIdx}-${System.nanoTime()}.mp3"
    val tmp = File(cacheDir, fName)
    return try {
      tmp.writeBytes(Base64.decode(b64, Base64.DEFAULT))
      val item = Chunk(b64, safeIdx, safeTotal, tmp)
      synchronized(lock) {
        if (isSingle || safeIdx == 0) {
          clearLocked()
          activeTotal = safeTotal
        }
        queue.addLast(item)
        isSingle to item
      }
    } catch (_: Throwable) {
      try { tmp.delete() } catch (_: Throwable) {}
      false to null
    }
  }

  fun pollNext(): Chunk? = synchronized(lock) {
    val next = queue.pollFirst()
    if (next != null) {
      cleanupActiveFileLocked()
      activeFile = next.file
    }
    next
  }

  fun hasPending(): Boolean = synchronized(lock) { queue.isNotEmpty() }

  fun getActiveTotal(): Int = synchronized(lock) { activeTotal }

  fun clear() = synchronized(lock) { clearLocked() }

  private fun clearLocked() {
    while (queue.isNotEmpty()) {
      val c = queue.pollFirst()
      try { c?.file?.delete() } catch (_: Throwable) {}
    }
    cleanupActiveFileLocked()
    activeTotal = 1
  }

  private fun cleanupActiveFileLocked() {
    activeFile?.let { f ->
      if (f.name.startsWith("flowos-ws-chunk-")) {
        try { f.delete() } catch (_: Throwable) {}
      }
    }
    activeFile = null
  }

  companion object {
    /** Converts a server JSONObject cleanly to a Map<String, Any?> for Expo sendEvent. */
    fun jsonToMap(obj: JSONObject): Map<String, Any?> {
      val out = mutableMapOf<String, Any?>()
      val keys = obj.keys()
      while (keys.hasNext()) {
        val k = keys.next()
        val v = obj.opt(k)
        out[k] = when (v) {
          JSONObject.NULL -> null
          is JSONObject -> v.toString()
          is org.json.JSONArray -> v.toString()
          else -> v
        }
      }
      return out
    }

    fun computeRms(buffer: ByteArray, length: Int): Double {
      var sum = 0.0
      var count = 0
      var i = 0
      while (i + 1 < length) {
        val sample = ((buffer[i + 1].toInt() shl 8) or (buffer[i].toInt() and 0xFF)).toShort()
        sum += (sample * sample).toDouble()
        count += 1
        i += 2
      }
      return if (count > 0) kotlin.math.sqrt(sum / count) else 0.0
    }

    fun wrapPcmAsWav(pcm: ByteArray, sampleRate: Int): ByteArray {
      val header = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
      header.put("RIFF".toByteArray()).putInt(36 + pcm.size)
      header.put("WAVE".toByteArray()).put("fmt ".toByteArray()).putInt(16)
      header.putShort(1).putShort(1).putInt(sampleRate).putInt(sampleRate * 2)
      header.putShort(2).putShort(16).put("data".toByteArray()).putInt(pcm.size)
      return header.array() + pcm
    }
  }
}
