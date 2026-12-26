import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const ScreenStreamNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowScreenStream") : null;

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[ScreenStream] native call error:", err?.message || String(err));
    return fallback;
  }
};

const safeListen = (eventName, callback) => {
  if (!ScreenStreamNative?.addListener || typeof callback !== "function") {
    return () => {};
  }
  try {
    const sub = ScreenStreamNative.addListener(eventName, callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};

/** Prompts for MediaProjection consent and starts low-FPS JPEG screen streaming. */
export const startScreenStream = ({ intervalMs = 1000, quality = 55, maxWidth = 720 } = {}) =>
  ScreenStreamNative?.startScreenStream
    ? safeCall(
        () => ScreenStreamNative.startScreenStream(Number(intervalMs), Number(quality), Number(maxWidth)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Stops active screen streaming cleanly. */
export const stopScreenStream = () =>
  ScreenStreamNative?.stopScreenStream
    ? safeCall(() => ScreenStreamNative.stopScreenStream(), { ok: false })
    : Promise.resolve({ ok: true });

/** Checks whether MediaProjection screen streaming is currently active. */
export const isStreaming = () =>
  ScreenStreamNative?.isStreaming
    ? safeCall(() => ScreenStreamNative.isStreaming(), { ok: false, streaming: false })
    : Promise.resolve({ ok: false, streaming: false });

/** Subscribes to { base64, width, height, timestamp } frames. */
export const addScreenFrameListener = (callback) => safeListen("onScreenFrame", callback);

/** Subscribes to { active, reason? } stream state changes. */
export const addScreenStreamStateListener = (callback) => safeListen("onScreenStreamState", callback);
