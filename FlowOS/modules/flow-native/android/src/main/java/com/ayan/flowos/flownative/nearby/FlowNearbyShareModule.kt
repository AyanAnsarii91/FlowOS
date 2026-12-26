package com.ayan.flowos.flownative.nearby

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy
import com.google.android.gms.tasks.Task
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Zero-internet P2P file transfer via Google Nearby Connections (PalmShare).
 * Supports BYTES metadata pairing regardless of arrival order, real GMS task
 * errors, endpoint-lost events, payload cancel, and explicit disconnect.
 */
class FlowNearbyShareModule : Module() {
  private val serviceId = "com.ayan.flowos.palmshare"
  private val strategy = Strategy.P2P_POINT_TO_POINT
  private val mainHandler = Handler(Looper.getMainLooper())

  private data class CompletedFile(val endpointId: String, val payloadId: Long, val defaultName: String, val uri: String, val sizeBytes: Long)
  private data class FileMeta(val fileName: String, val mimeType: String, val sizeBytes: Long)

  private val incomingFiles = ConcurrentHashMap<Long, Payload>()
  private val incomingMeta = ConcurrentHashMap<Long, Map<String, Any?>>()
  private val completedUnmatchedFiles = ConcurrentHashMap<Long, CompletedFile>()
  private val activeOutgoingPayloads = ConcurrentHashMap<Long, String>()
  private val outgoingMetaPayloadIds = ConcurrentHashMap.newKeySet<Long>()
  private val connectedEndpoints = ConcurrentHashMap.newKeySet<String>()

  private fun safeEmit(name: String, payload: Map<String, Any?>) {
    try { sendEvent(name, payload) } catch (_: Throwable) {}
  }

  private fun client() = appContext.reactContext?.let { Nearby.getConnectionsClient(it) }

  private fun singleSettle(promise: Promise): (Map<String, Any?>) -> Unit {
    val settled = AtomicBoolean(false)
    return { result -> if (settled.compareAndSet(false, true)) try { promise.resolve(result) } catch (_: Throwable) {} }
  }

  private fun removeOutgoingForEndpoint(endpointId: String) {
    val it = activeOutgoingPayloads.entries.iterator()
    while (it.hasNext()) {
      if (it.next().value == endpointId) it.remove()
    }
  }

  private fun attachTask(
    task: Task<*>,
    settle: (Map<String, Any?>) -> Unit,
    okPayload: Map<String, Any?>,
    failCode: String,
    onSuccess: (() -> Unit)? = null,
    onFailure: (() -> Unit)? = null
  ) {
    task.addOnSuccessListener { onSuccess?.invoke(); settle(okPayload) }
      .addOnFailureListener { err -> onFailure?.invoke(); settle(mapOf("ok" to false, "reason" to (err.message ?: failCode))) }
      .addOnCanceledListener { onFailure?.invoke(); settle(mapOf("ok" to false, "reason" to "${failCode}_canceled")) }
  }

  private fun emitFileReceived(endpointId: String, payloadId: Long, defaultName: String, uri: String, fallbackSize: Long, meta: Map<String, Any?>?) {
    val resolvedName = (meta?.get("fileName") as? String)?.takeIf { it.isNotBlank() } ?: defaultName
    val resolvedMime = (meta?.get("mimeType") as? String)?.takeIf { it.isNotBlank() } ?: "application/octet-stream"
    val resolvedSize = (meta?.get("sizeBytes") as? Number)?.toLong()?.takeIf { it >= 0L } ?: fallbackSize
    val transferId = (meta?.get("transferId") as? String)?.takeIf { it.isNotBlank() } ?: ""
    safeEmit(
      "onFileReceived",
      mapOf(
        "endpointId" to endpointId, "payloadId" to payloadId, "payloadIdStr" to payloadId.toString(),
        "transferId" to transferId, "fileName" to resolvedName, "mimeType" to resolvedMime,
        "sizeBytes" to resolvedSize, "uri" to uri, "localUri" to uri
      )
    )
  }

  private fun handleMetadataPayload(payload: Payload) {
    val bytes = payload.asBytes() ?: return
    try {
      val json = JSONObject(String(bytes, Charsets.UTF_8))
      if (json.optString("type") != "palmshare_meta" || !json.has("filePayloadId")) return
      val filePayloadId = json.getLong("filePayloadId")
      val meta = mapOf<String, Any?>(
        "transferId" to json.optString("transferId", ""),
        "fileName" to json.optString("fileName", ""),
        "mimeType" to json.optString("mimeType", "application/octet-stream"),
        "sizeBytes" to json.optLong("sizeBytes", -1L)
      )
      val pending = completedUnmatchedFiles.remove(filePayloadId)
      if (pending != null) {
        emitFileReceived(pending.endpointId, pending.payloadId, pending.defaultName, pending.uri, pending.sizeBytes, meta)
      } else {
        incomingMeta[filePayloadId] = meta
      }
    } catch (_: Throwable) {}
  }

  private val payloadCallback = object : PayloadCallback() {
    override fun onPayloadReceived(endpointId: String, payload: Payload) {
      when (payload.type) {
        Payload.Type.FILE -> incomingFiles[payload.id] = payload
        Payload.Type.BYTES -> handleMetadataPayload(payload)
        else -> {}
      }
    }

    override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {
      if (outgoingMetaPayloadIds.contains(update.payloadId)) {
        if (update.status != PayloadTransferUpdate.Status.IN_PROGRESS) outgoingMetaPayloadIds.remove(update.payloadId)
        return
      }
      val state = when (update.status) {
        PayloadTransferUpdate.Status.SUCCESS -> "success"
        PayloadTransferUpdate.Status.FAILURE -> "failure"
        PayloadTransferUpdate.Status.CANCELED -> "canceled"
        else -> "in_progress"
      }
      safeEmit(
        "onTransferUpdate",
        mapOf(
          "endpointId" to endpointId, "payloadId" to update.payloadId, "payloadIdStr" to update.payloadId.toString(),
          "state" to state, "bytesTransferred" to update.bytesTransferred, "totalBytes" to update.totalBytes
        )
      )
      if (update.status == PayloadTransferUpdate.Status.SUCCESS) {
        activeOutgoingPayloads.remove(update.payloadId)
        val filePayload = incomingFiles.remove(update.payloadId) ?: return
        val asFile = filePayload.asFile()
        val file = asFile?.asJavaFile()
        val uri = asFile?.asUri()?.toString() ?: file?.absolutePath.orEmpty()
        val defaultName = file?.name ?: "palmshare_${update.payloadId}"
        val fallbackSize = asFile?.size?.takeIf { it > 0L }
          ?: file?.length()?.takeIf { it > 0L }
          ?: update.totalBytes.takeIf { it > 0L }
          ?: 0L
        val meta = incomingMeta.remove(update.payloadId)
        if (meta != null) {
          emitFileReceived(endpointId, update.payloadId, defaultName, uri, fallbackSize, meta)
        } else {
          completedUnmatchedFiles[update.payloadId] = CompletedFile(endpointId, update.payloadId, defaultName, uri, fallbackSize)
          mainHandler.postDelayed({
            val pending = completedUnmatchedFiles.remove(update.payloadId) ?: return@postDelayed
            emitFileReceived(pending.endpointId, pending.payloadId, pending.defaultName, pending.uri, pending.sizeBytes, incomingMeta.remove(update.payloadId))
          }, 1500L)
        }
      } else if (update.status != PayloadTransferUpdate.Status.IN_PROGRESS) {
        activeOutgoingPayloads.remove(update.payloadId)
        incomingFiles.remove(update.payloadId)?.let { try { it.close() } catch (_: Throwable) {} }
        incomingMeta.remove(update.payloadId)
        completedUnmatchedFiles.remove(update.payloadId)
      }
    }
  }

  private val connectionCallback = object : ConnectionLifecycleCallback() {
    override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
      safeEmit("onConnectionInitiated", mapOf("endpointId" to endpointId, "endpointName" to info.endpointName, "authToken" to info.authenticationDigits))
    }

    override fun onConnectionResult(endpointId: String, result: ConnectionResolution) {
      if (result.status.isSuccess) connectedEndpoints.add(endpointId) else connectedEndpoints.remove(endpointId)
      safeEmit("onConnectionResult", mapOf("endpointId" to endpointId, "connected" to result.status.isSuccess, "statusCode" to result.status.statusCode))
    }

    override fun onDisconnected(endpointId: String) {
      connectedEndpoints.remove(endpointId)
      removeOutgoingForEndpoint(endpointId)
      safeEmit("onConnectionResult", mapOf("endpointId" to endpointId, "connected" to false, "statusCode" to -1))
    }
  }

  private val discoveryCallback = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
      safeEmit("onEndpointFound", mapOf("endpointId" to endpointId, "endpointName" to info.endpointName))
    }

    override fun onEndpointLost(endpointId: String) {
      safeEmit("onEndpointLost", mapOf("endpointId" to endpointId))
    }
  }

  private fun clearState() {
    mainHandler.removeCallbacksAndMessages(null)
    incomingFiles.values.forEach { try { it.close() } catch (_: Throwable) {} }
    incomingFiles.clear()
    incomingMeta.clear()
    completedUnmatchedFiles.clear()
    activeOutgoingPayloads.clear()
    outgoingMetaPayloadIds.clear()
    connectedEndpoints.clear()
  }

  private fun guessMimeType(name: String): String {
    val ext = name.substringAfterLast('.', "").lowercase()
    return if (ext.isNotEmpty()) MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream" else "application/octet-stream"
  }

  private fun resolveFileMeta(ctx: Context, fileUriOrPath: String, overrideMeta: Map<String, Any?>?): FileMeta {
    var name = (overrideMeta?.get("fileName") as? String)?.trim().orEmpty()
    var mime = (overrideMeta?.get("mimeType") as? String)?.trim().orEmpty()
    var size = (overrideMeta?.get("sizeBytes") as? Number)?.toLong() ?: -1L
    if (fileUriOrPath.startsWith("content://")) {
      val uri = Uri.parse(fileUriOrPath)
      if (mime.isEmpty()) mime = ctx.contentResolver.getType(uri).orEmpty()
      if (name.isEmpty() || size < 0L) {
        try {
          ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
              if (name.isEmpty()) name = c.getString(0).orEmpty()
              if (size < 0L && !c.isNull(1)) size = c.getLong(1)
            }
          }
        } catch (_: Throwable) {}
      }
    } else {
      val f = File(fileUriOrPath.removePrefix("file://"))
      if (name.isEmpty()) name = f.name
      if (size < 0L && f.exists()) size = f.length()
    }
    val finalName = name.ifEmpty { "palmshare_${System.currentTimeMillis()}" }
    return FileMeta(finalName, mime.ifEmpty { guessMimeType(finalName) }, size.coerceAtLeast(0L))
  }

  private fun performSendFile(endpointId: String, fileUriOrPath: String, overrideMeta: Map<String, Any?>?, promise: Promise) {
    val settle = singleSettle(promise)
    val ctx = appContext.reactContext ?: return settle(mapOf("ok" to false, "reason" to "no_context"))
    val c = client() ?: return settle(mapOf("ok" to false, "reason" to "no_context"))
    val fileMeta = resolveFileMeta(ctx, fileUriOrPath, overrideMeta)
    val transferId = (overrideMeta?.get("transferId") as? String)?.trim()?.takeIf { it.isNotEmpty() } ?: UUID.randomUUID().toString()
    var ownershipTransferred = false
    var pfdToClose: ParcelFileDescriptor? = null
    try {
      val filePayload = if (fileUriOrPath.startsWith("content://")) {
        val pfd = ctx.contentResolver.openFileDescriptor(Uri.parse(fileUriOrPath), "r")
          ?: return settle(mapOf("ok" to false, "reason" to "cannot_open_uri"))
        pfdToClose = pfd
        Payload.fromFile(pfd).also { ownershipTransferred = true }
      } else {
        val target = File(fileUriOrPath.removePrefix("file://"))
        if (!target.exists() || !target.canRead()) return settle(mapOf("ok" to false, "reason" to "file_not_readable"))
        Payload.fromFile(target)
      }
      val metaJson = JSONObject().apply {
        put("type", "palmshare_meta"); put("transferId", transferId); put("fileName", fileMeta.fileName)
        put("mimeType", fileMeta.mimeType); put("sizeBytes", fileMeta.sizeBytes); put("filePayloadId", filePayload.id)
      }
      val metaPayload = Payload.fromBytes(metaJson.toString().toByteArray(Charsets.UTF_8))
      outgoingMetaPayloadIds.add(metaPayload.id)
      activeOutgoingPayloads[filePayload.id] = endpointId
      val cleanupFail: () -> Unit = {
        outgoingMetaPayloadIds.remove(metaPayload.id)
        activeOutgoingPayloads.remove(filePayload.id)
        try { filePayload.close() } catch (_: Throwable) {}
      }
      c.sendPayload(endpointId, metaPayload)
        .addOnSuccessListener {
          attachTask(
            task = c.sendPayload(endpointId, filePayload),
            settle = settle,
            okPayload = mapOf(
              "ok" to true, "payloadId" to filePayload.id, "payloadIdStr" to filePayload.id.toString(),
              "transferId" to transferId, "fileName" to fileMeta.fileName,
              "mimeType" to fileMeta.mimeType, "sizeBytes" to fileMeta.sizeBytes
            ),
            failCode = "send_file_failed",
            onFailure = { activeOutgoingPayloads.remove(filePayload.id); try { filePayload.close() } catch (_: Throwable) {} }
          )
        }
        .addOnFailureListener { err -> cleanupFail(); settle(mapOf("ok" to false, "reason" to (err.message ?: "send_meta_failed"))) }
        .addOnCanceledListener { cleanupFail(); settle(mapOf("ok" to false, "reason" to "send_meta_canceled")) }
    } catch (err: Throwable) {
      if (!ownershipTransferred) try { pfdToClose?.close() } catch (_: Throwable) {}
      settle(mapOf("ok" to false, "reason" to (err.message ?: "send_file_failed")))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowNearbyShare")
    Events("onEndpointFound", "onEndpointLost", "onConnectionInitiated", "onConnectionResult", "onTransferUpdate", "onFileReceived")

    OnDestroy {
      try { client()?.stopAllEndpoints() } catch (_: Throwable) {}
      clearState()
    }

    AsyncFunction("startAdvertising") { deviceName: String, promise: Promise ->
      val settle = singleSettle(promise)
      val c = client() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "no_context"))
      try {
        attachTask(c.startAdvertising(deviceName, serviceId, connectionCallback, AdvertisingOptions.Builder().setStrategy(strategy).build()), settle, mapOf("ok" to true), "advertise_failed")
      } catch (err: Throwable) { settle(mapOf("ok" to false, "reason" to (err.message ?: "advertise_failed"))) }
      null
    }

    AsyncFunction("startDiscovery") { promise: Promise ->
      val settle = singleSettle(promise)
      val c = client() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "no_context"))
      try {
        attachTask(c.startDiscovery(serviceId, discoveryCallback, DiscoveryOptions.Builder().setStrategy(strategy).build()), settle, mapOf("ok" to true), "discovery_failed")
      } catch (err: Throwable) { settle(mapOf("ok" to false, "reason" to (err.message ?: "discovery_failed"))) }
      null
    }

    AsyncFunction("stopAll") {
      try { client()?.apply { stopAdvertising(); stopDiscovery(); stopAllEndpoints() } } catch (_: Throwable) {}
      clearState()
      return@AsyncFunction mapOf("ok" to true)
    }

    AsyncFunction("disconnectFromEndpoint") { endpointId: String ->
      try {
        client()?.disconnectFromEndpoint(endpointId)
        connectedEndpoints.remove(endpointId)
        removeOutgoingForEndpoint(endpointId)
        mapOf("ok" to true)
      } catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "disconnect_failed")) }
    }

    AsyncFunction("cancelPayload") { payloadIdStr: String, promise: Promise ->
      val settle = singleSettle(promise)
      val payloadId = payloadIdStr.trim().toLongOrNull() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "invalid_payload_id"))
      val c = client() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "no_context"))
      try {
        attachTask(
          task = c.cancelPayload(payloadId),
          settle = settle,
          okPayload = mapOf("ok" to true, "payloadIdStr" to payloadIdStr),
          failCode = "cancel_payload_failed",
          onSuccess = {
            activeOutgoingPayloads.remove(payloadId)
            incomingFiles.remove(payloadId)?.let { try { it.close() } catch (_: Throwable) {} }
            incomingMeta.remove(payloadId)
            completedUnmatchedFiles.remove(payloadId)
          }
        )
      } catch (err: Throwable) { settle(mapOf("ok" to false, "reason" to (err.message ?: "cancel_payload_failed"))) }
      null
    }

    AsyncFunction("connectToEndpoint") { endpointId: String, localName: String, promise: Promise ->
      val settle = singleSettle(promise)
      val c = client() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "no_context"))
      try { attachTask(c.requestConnection(localName, endpointId, connectionCallback), settle, mapOf("ok" to true), "connect_failed") }
      catch (err: Throwable) { settle(mapOf("ok" to false, "reason" to (err.message ?: "connect_failed"))) }
      null
    }

    AsyncFunction("acceptConnection") { endpointId: String, promise: Promise ->
      val settle = singleSettle(promise)
      val c = client() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "no_context"))
      try { attachTask(c.acceptConnection(endpointId, payloadCallback), settle, mapOf("ok" to true), "accept_failed") }
      catch (err: Throwable) { settle(mapOf("ok" to false, "reason" to (err.message ?: "accept_failed"))) }
      null
    }

    AsyncFunction("rejectConnection") { endpointId: String, promise: Promise ->
      val settle = singleSettle(promise)
      val c = client() ?: return@AsyncFunction settle(mapOf("ok" to false, "reason" to "no_context"))
      try { attachTask(c.rejectConnection(endpointId), settle, mapOf("ok" to true), "reject_failed") }
      catch (err: Throwable) { settle(mapOf("ok" to false, "reason" to (err.message ?: "reject_failed"))) }
      null
    }

    AsyncFunction("sendFile") { endpointId: String, fileUriOrPath: String, promise: Promise ->
      performSendFile(endpointId, fileUriOrPath, null, promise)
      null
    }

    AsyncFunction("sendFileWithMetadata") { endpointId: String, fileUriOrPath: String, metadata: Map<String, Any?>?, promise: Promise ->
      performSendFile(endpointId, fileUriOrPath, metadata, promise)
      null
    }
  }
}
