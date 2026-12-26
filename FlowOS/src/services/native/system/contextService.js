import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const ContextNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowContext") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[ContextService] error:", err?.message || String(err));
    return fallback;
  }
};

const safeListen = (eventName, callback) => {
  if (!ContextNative?.addListener || typeof callback !== "function") return () => {};
  try {
    const sub = ContextNative.addListener(eventName, callback);
    return () => { try { sub?.remove?.(); } catch { /* safe ignore */ } };
  } catch {
    return () => {};
  }
};

export const startContextWatch = () =>
  ContextNative?.startContextWatch
    ? safeCall(() => ContextNative.startContextWatch(), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const stopContextWatch = () =>
  ContextNative?.stopContextWatch
    ? safeCall(() => ContextNative.stopContextWatch(), { ok: true })
    : Promise.resolve({ ok: true });

export const getCurrentNetworkState = () =>
  ContextNative?.getCurrentNetworkState
    ? safeCall(() => ContextNative.getCurrentNetworkState(), { isOnline: false, type: "none" })
    : Promise.resolve({ isOnline: false, type: "none" });

export const addUserUnlockListener = (cb) => safeListen("onUserUnlock", cb);
export const addNetworkChangeListener = (cb) => safeListen("onNetworkChange", cb);
export const addAudioDeviceChangeListener = (cb) => safeListen("onAudioDeviceChange", cb);
