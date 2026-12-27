import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

// Matches clipboard/FlowClipboardModule.kt (Name("FlowClipboardWatch"), avoiding device/FlowClipboard collision).
const ClipboardWatchNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowClipboardWatch") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[ClipboardWatch] error:", err?.message || String(err));
    return fallback;
  }
};

/** Reads the current primary clipboard text. */
export const getClipboardText = () =>
  ClipboardWatchNative?.getClipboardText
    ? safeCall(() => ClipboardWatchNative.getClipboardText(), { ok: false, text: "", length: 0 })
    : Promise.resolve({ ok: false, text: "", length: 0, reason: "native_unavailable" });

/** Writes plain text to the primary clipboard. */
export const setClipboardText = (text) =>
  ClipboardWatchNative?.setClipboardText
    ? safeCall(() => ClipboardWatchNative.setClipboardText(String(text ?? "")), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Starts emitting onClipboardChange events when primary clip changes. */
export const startClipboardWatch = () =>
  ClipboardWatchNative?.startClipboardWatch
    ? safeCall(() => ClipboardWatchNative.startClipboardWatch(), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Stops watching clipboard changes. */
export const stopClipboardWatch = () =>
  ClipboardWatchNative?.stopClipboardWatch
    ? safeCall(() => ClipboardWatchNative.stopClipboardWatch(), { ok: true })
    : Promise.resolve({ ok: true });

export const addClipboardChangeListener = (cb) =>
  ClipboardWatchNative?.addListener
    ? ClipboardWatchNative.addListener("onClipboardChange", cb)
    : null;
