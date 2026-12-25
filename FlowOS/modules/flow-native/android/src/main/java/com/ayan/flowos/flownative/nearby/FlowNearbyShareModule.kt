package com.ayan.flowos.flownative.nearby

import android.net.Uri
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
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Zero-internet P2P file transfer via Google Nearby Connections (PalmShare).
 */
class FlowNearbyShareModule : Module() {
  private val serviceId = "com.ayan.flowos.palmshare"
  private val strategy = Strategy.P2P_POINT_TO_POINT
  private val incomingFiles = mutableMapOf<Long, Payload>()

  private fun safeEmit(name: String, payload: Map<String, Any?>) {
    try { sendEvent(name, payload) } catch (_: Throwable) {}
  }

  private fun client() = appContext.reactContext?.let { Nearby.getConnectionsClient(it) }

  private val payloadCallback = object : PayloadCallback() {
    override fun onPayloadReceived(endpointId: String, payload: Payload) {
      if (payload.type == Payload.Type.FILE) {
        incomingFiles[payload.id] = payload
      }
    }

    override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {
      val state = when (update.status) {
        PayloadTransferUpdate.Status.SUCCESS -> "success"
        PayloadTransferUpdate.Status.FAILURE -> "failure"
        PayloadTransferUpdate.Status.CANCELED -> "canceled"
        else -> "in_progress"
      }
      safeEmit(
        "onTransferUpdate",
        mapOf(
          "endpointId" to endpointId,
          "payloadId" to update.payloadId,
          "state" to state,
          "bytesTransferred" to update.bytesTransferred,
          "totalBytes" to update.totalBytes
        )
      )
      if (update.status == PayloadTransferUpdate.Status.SUCCESS) {
        val filePayload = incomingFiles.remove(update.payloadId) ?: return
        val file = filePayload.asFile()?.asJavaFile()
        val uri = filePayload.asFile()?.asUri()?.toString() ?: file?.absolutePath.orEmpty()
        safeEmit(
          "onFileReceived",
          mapOf(
            "endpointId" to endpointId,
            "payloadId" to update.payloadId,
            "fileName" to (file?.name ?: "palmshare_${update.payloadId}"),
            "uri" to uri
          )
        )
      } else if (update.status != PayloadTransferUpdate.Status.IN_PROGRESS) {
        incomingFiles.remove(update.payloadId)
      }
    }
  }

  private val connectionCallback = object : ConnectionLifecycleCallback() {
    override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
      safeEmit("onConnectionInitiated", mapOf("endpointId" to endpointId, "endpointName" to info.endpointName, "authToken" to info.authenticationDigits))
    }
    override fun onConnectionResult(endpointId: String, result: ConnectionResolution) {
      safeEmit("onConnectionResult", mapOf("endpointId" to endpointId, "connected" to result.status.isSuccess, "statusCode" to result.status.statusCode))
    }
    override fun onDisconnected(endpointId: String) {
      safeEmit("onConnectionResult", mapOf("endpointId" to endpointId, "connected" to false, "statusCode" to -1))
    }
  }

  private val discoveryCallback = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
      safeEmit("onEndpointFound", mapOf("endpointId" to endpointId, "endpointName" to info.endpointName))
    }
    override fun onEndpointLost(endpointId: String) {}
  }

  override fun definition() = ModuleDefinition {
    Name("FlowNearbyShare")
    Events("onEndpointFound", "onConnectionInitiated", "onConnectionResult", "onTransferUpdate", "onFileReceived")

    OnDestroy {
      try { client()?.stopAllEndpoints() } catch (_: Throwable) {}
      incomingFiles.clear()
    }

    AsyncFunction("startAdvertising") { deviceName: String ->
      val c = client() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        c.startAdvertising(deviceName, serviceId, connectionCallback, AdvertisingOptions.Builder().setStrategy(strategy).build())
        mapOf("ok" to true)
      } catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "advertise_failed")) }
    }

    AsyncFunction("startDiscovery") {
      val c = client() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        c.startDiscovery(serviceId, discoveryCallback, DiscoveryOptions.Builder().setStrategy(strategy).build())
        mapOf("ok" to true)
      } catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "discovery_failed")) }
    }

    AsyncFunction("stopAll") {
      try {
        client()?.apply { stopAdvertising(); stopDiscovery(); stopAllEndpoints() }
        incomingFiles.clear()
      } catch (_: Throwable) {}
      return@AsyncFunction mapOf("ok" to true)
    }

    AsyncFunction("connectToEndpoint") { endpointId: String, localName: String ->
      val c = client() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        c.requestConnection(localName, endpointId, connectionCallback)
        mapOf("ok" to true)
      } catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "connect_failed")) }
    }

    AsyncFunction("acceptConnection") { endpointId: String ->
      val c = client() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try { c.acceptConnection(endpointId, payloadCallback); mapOf("ok" to true) }
      catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "accept_failed")) }
    }

    AsyncFunction("rejectConnection") { endpointId: String ->
      val c = client() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try { c.rejectConnection(endpointId); mapOf("ok" to true) }
      catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "reject_failed")) }
    }

    AsyncFunction("sendFile") { endpointId: String, fileUriOrPath: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val c = client() ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val payload = if (fileUriOrPath.startsWith("content://")) {
          val pfd = ctx.contentResolver.openFileDescriptor(Uri.parse(fileUriOrPath), "r")
            ?: return@AsyncFunction mapOf("ok" to false, "reason" to "cannot_open_uri")
          Payload.fromFile(pfd)
        } else {
          val clean = fileUriOrPath.removePrefix("file://")
          Payload.fromFile(File(clean))
        }
        c.sendPayload(endpointId, payload)
        mapOf("ok" to true, "payloadId" to payload.id)
      } catch (err: Throwable) { mapOf("ok" to false, "reason" to (err.message ?: "send_file_failed")) }
    }
  }
}
