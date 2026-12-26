import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const getModule = (name) =>
  Platform.OS === "android" ? requireOptionalNativeModule(name) : null;

const NearbyNative = getModule("FlowNearbyShare");
const MediaStoreNative = getModule("FlowMediaStore");
const ScreenshotNative = getModule("FlowScreenshot");

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[NearbyShare] error:", err?.message || String(err));
    return fallback;
  }
};

const safeListen = (eventName, callback) => {
  if (!NearbyNative?.addListener || typeof callback !== "function") return () => {};
  try {
    const sub = NearbyNative.addListener(eventName, callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};

// Safe feature-detection flags for pre-rebuild APKs
export const isNearbyAvailable = Boolean(NearbyNative?.startAdvertising);
export const hasEnhancedNearby = Boolean(
  NearbyNative?.cancelPayload &&
  NearbyNative?.disconnectFromEndpoint &&
  NearbyNative?.sendFileWithMetadata
);
export const hasStreamingSave = Boolean(MediaStoreNative?.saveFileUriToDownloads);
export const hasScreenshotToFile = Boolean(ScreenshotNative?.captureScreenToFile);

export const startAdvertising = (deviceName = "FlowOS") =>
  NearbyNative?.startAdvertising
    ? safeCall(() => NearbyNative.startAdvertising(String(deviceName)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const startDiscovery = () =>
  NearbyNative?.startDiscovery
    ? safeCall(() => NearbyNative.startDiscovery(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const stopAll = () =>
  NearbyNative?.stopAll
    ? safeCall(() => NearbyNative.stopAll(), { ok: true })
    : Promise.resolve({ ok: true });

export const connectToEndpoint = (endpointId, localName = "FlowOS") =>
  NearbyNative?.connectToEndpoint
    ? safeCall(() => NearbyNative.connectToEndpoint(String(endpointId), String(localName)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const acceptConnection = (endpointId) =>
  NearbyNative?.acceptConnection
    ? safeCall(() => NearbyNative.acceptConnection(String(endpointId)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const rejectConnection = (endpointId) =>
  NearbyNative?.rejectConnection
    ? safeCall(() => NearbyNative.rejectConnection(String(endpointId)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const disconnectFromEndpoint = (endpointId) =>
  NearbyNative?.disconnectFromEndpoint
    ? safeCall(() => NearbyNative.disconnectFromEndpoint(String(endpointId)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const cancelPayload = (payloadId) => {
  const idStr = payloadId != null ? String(payloadId) : "";
  if (!idStr) return Promise.resolve({ ok: false, reason: "invalid_payload_id" });
  return NearbyNative?.cancelPayload
    ? safeCall(() => NearbyNative.cancelPayload(idStr), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
};

export const sendFile = (endpointId, fileUriOrPath, metadata = null) => {
  if (metadata && NearbyNative?.sendFileWithMetadata) {
    return safeCall(
      () =>
        NearbyNative.sendFileWithMetadata(String(endpointId), String(fileUriOrPath), {
          transferId: metadata.transferId ? String(metadata.transferId) : undefined,
          fileName: metadata.fileName ? String(metadata.fileName) : undefined,
          mimeType: metadata.mimeType ? String(metadata.mimeType) : undefined,
          sizeBytes: typeof metadata.sizeBytes === "number" && metadata.sizeBytes >= 0 ? metadata.sizeBytes : undefined,
        }),
      { ok: false, reason: "error" }
    );
  }
  return NearbyNative?.sendFile
    ? safeCall(() => NearbyNative.sendFile(String(endpointId), String(fileUriOrPath)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
};

export const sendFileWithMetadata = (endpointId, fileUriOrPath, metadata = {}) =>
  sendFile(endpointId, fileUriOrPath, metadata);

export const addEndpointFoundListener = (cb) => safeListen("onEndpointFound", cb);
export const addEndpointLostListener = (cb) => safeListen("onEndpointLost", cb);
export const addConnectionInitiatedListener = (cb) => safeListen("onConnectionInitiated", cb);
export const addConnectionResultListener = (cb) => safeListen("onConnectionResult", cb);
export const addTransferUpdateListener = (cb) => safeListen("onTransferUpdate", cb);
export const addFileReceivedListener = (cb) => safeListen("onFileReceived", cb);
