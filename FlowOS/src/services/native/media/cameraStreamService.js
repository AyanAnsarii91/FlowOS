import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const CameraStreamNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowCameraStream") : null;

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[CameraStream] native call error:", err?.message || String(err));
    return fallback;
  }
};

const safeListen = (eventName, callback) => {
  if (!CameraStreamNative?.addListener || typeof callback !== "function") {
    return () => {};
  }
  try {
    const sub = CameraStreamNative.addListener(eventName, callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};

/** Starts low-FPS Camera2 JPEG frame streaming ("back" | "front"). */
export const startCameraStream = ({ facing = "back", intervalMs = 1000, quality = 55, maxWidth = 640 } = {}) =>
  CameraStreamNative?.startCameraStream
    ? safeCall(
        () => CameraStreamNative.startCameraStream(String(facing), Number(intervalMs), Number(quality), Number(maxWidth)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Stops active camera streaming cleanly. */
export const stopCameraStream = () =>
  CameraStreamNative?.stopCameraStream
    ? safeCall(() => CameraStreamNative.stopCameraStream(), { ok: false })
    : Promise.resolve({ ok: true });

/** Switches between front and back camera lenses (or targets a specific facing). */
export const switchCamera = (facing = null) =>
  CameraStreamNative?.switchCamera
    ? safeCall(() => CameraStreamNative.switchCamera(facing ? String(facing) : null), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Checks whether camera streaming is active and which lens is selected. */
export const isStreaming = () =>
  CameraStreamNative?.isStreaming
    ? safeCall(() => CameraStreamNative.isStreaming(), { ok: false, streaming: false, facing: "back" })
    : Promise.resolve({ ok: false, streaming: false, facing: "back" });

/** Subscribes to { base64, width, height, facing, ts } camera frames. */
export const addCameraFrameListener = (callback) => safeListen("onCameraFrame", callback);

/** Subscribes to { active, facing?, reason? } stream state events. */
export const addCameraStreamStateListener = (callback) => safeListen("onCameraStreamState", callback);
