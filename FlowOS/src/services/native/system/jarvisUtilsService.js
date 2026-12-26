import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const getModule = (name) =>
  Platform.OS === "android" ? requireOptionalNativeModule(name) : null;

const ClipboardNative = getModule("FlowClipboard");
const HardwareNative = getModule("FlowHardware");
const ClockNative = getModule("FlowClock");
const MediaNative = getModule("FlowMedia");
const GlobalActionsNative = getModule("FlowGlobalActions");

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[JarvisUtils] native call error:", err?.message || String(err));
    return fallback;
  }
};

// --- Clipboard ---
export const getClipboardText = () =>
  ClipboardNative?.getClipboardText
    ? safeCall(() => ClipboardNative.getClipboardText(), { ok: false, text: "", reason: "error" })
    : Promise.resolve({ ok: false, text: "", reason: "native_unavailable" });

export const setClipboardText = (text = "", label = "FlowOS") =>
  ClipboardNative?.setClipboardText
    ? safeCall(() => ClipboardNative.setClipboardText(String(text), String(label)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Hardware ---
export const setTorch = (enabled = false) =>
  HardwareNative?.setTorch
    ? safeCall(() => HardwareNative.setTorch(Boolean(enabled)), { ok: false, enabled: false, reason: "error" })
    : Promise.resolve({ ok: false, enabled: false, reason: "native_unavailable" });

export const setKeepAwake = (enabled = false) =>
  HardwareNative?.setKeepAwake
    ? safeCall(() => HardwareNative.setKeepAwake(Boolean(enabled)), { ok: false, enabled: false, reason: "error" })
    : Promise.resolve({ ok: false, enabled: false, reason: "native_unavailable" });

// --- Clock ---
export const setAlarm = ({ hour, minute = 0, message = "FlowOS Alarm", skipUi = true } = {}) =>
  ClockNative?.setAlarm
    ? safeCall(
        () => ClockNative.setAlarm(Number(hour), Number(minute), String(message), Boolean(skipUi)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const setTimer = ({ seconds, message = "FlowOS Timer", skipUi = true } = {}) =>
  ClockNative?.setTimer
    ? safeCall(
        () => ClockNative.setTimer(Number(seconds), String(message), Boolean(skipUi)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Media ---
export const sendMediaKey = (action = "playPause") =>
  MediaNative?.sendMediaKey
    ? safeCall(() => MediaNative.sendMediaKey(String(action)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Global Actions ---
export const lockScreen = () =>
  GlobalActionsNative?.lockScreen
    ? safeCall(() => GlobalActionsNative.lockScreen(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const takeScreenshot = () =>
  GlobalActionsNative?.takeScreenshot
    ? safeCall(() => GlobalActionsNative.takeScreenshot(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
