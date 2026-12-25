import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NearbyNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowNearbyShare") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[NearbyShare] error:", err?.message || String(err));
    return fallback;
  }
};

const safeListen = (eventName, callback) => {
  if (!NearbyNative?.addListener || typeof callback !== "function") return () => {};
  try {
    const sub = NearbyNative.addListener(eventName, callback);
    return () => { try { sub?.remove?.(); } catch { /* safe ignore */ } };
  } catch {
    return () => {};
  }
};

export const startAdvertising = (deviceName = "FlowOS") =>
  NearbyNative?.startAdvertising
    ? safeCall(() => NearbyNative.startAdvertising(String(deviceName)), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const startDiscovery = () =>
  NearbyNative?.startDiscovery
    ? safeCall(() => NearbyNative.startDiscovery(), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const stopAll = () =>
  NearbyNative?.stopAll
    ? safeCall(() => NearbyNative.stopAll(), { ok: true })
    : Promise.resolve({ ok: true });

export const connectToEndpoint = (endpointId, localName = "FlowOS") =>
  NearbyNative?.connectToEndpoint
    ? safeCall(() => NearbyNative.connectToEndpoint(String(endpointId), String(localName)), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const acceptConnection = (endpointId) =>
  NearbyNative?.acceptConnection
    ? safeCall(() => NearbyNative.acceptConnection(String(endpointId)), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const rejectConnection = (endpointId) =>
  NearbyNative?.rejectConnection
    ? safeCall(() => NearbyNative.rejectConnection(String(endpointId)), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const sendFile = (endpointId, fileUriOrPath) =>
  NearbyNative?.sendFile
    ? safeCall(() => NearbyNative.sendFile(String(endpointId), String(fileUriOrPath)), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const addEndpointFoundListener = (cb) => safeListen("onEndpointFound", cb);
export const addConnectionInitiatedListener = (cb) => safeListen("onConnectionInitiated", cb);
export const addConnectionResultListener = (cb) => safeListen("onConnectionResult", cb);
export const addTransferUpdateListener = (cb) => safeListen("onTransferUpdate", cb);
export const addFileReceivedListener = (cb) => safeListen("onFileReceived", cb);
