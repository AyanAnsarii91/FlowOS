import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import {
  isIgnoringBatteryOptimizations as sysIsIgnoringBatteryOptimizations,
  requestIgnoreBatteryOptimizations as sysRequestIgnoreBatteryOptimizations,
} from "../system/device/systemService";

const getModule = (name) =>
  Platform.OS === "android" ? requireOptionalNativeModule(name) : null;

const OverlayNative = getModule("FlowOverlay");
const ScreenshotNative = getModule("FlowScreenshot");
const GestureExtrasNative = getModule("FlowGestureExtras");

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[SkydiveExtras] native call error:", err?.message || String(err));
    return fallback;
  }
};

// --- Overlay (Status Pill + Highlight Ring) ---
export const canDrawOverlays = () =>
  OverlayNative?.canDrawOverlays
    ? safeCall(() => OverlayNative.canDrawOverlays(), false)
    : Promise.resolve(false);

export const openOverlaySettings = () =>
  OverlayNative?.openOverlaySettings
    ? safeCall(() => OverlayNative.openOverlaySettings(), false)
    : Promise.resolve(false);

export const showStatusPill = (text = "FlowOS Active") =>
  OverlayNative?.showStatusPill
    ? safeCall(() => OverlayNative.showStatusPill(String(text)), false)
    : Promise.resolve(false);

export const hideOverlay = () =>
  OverlayNative?.hideOverlay
    ? safeCall(() => OverlayNative.hideOverlay(), undefined)
    : Promise.resolve(undefined);

export const showHighlight = ({ x, y, radiusPx = 64, label = null, normalized = true } = {}) =>
  OverlayNative?.showHighlight
    ? safeCall(
        () =>
          OverlayNative.showHighlight(
            Number(x),
            Number(y),
            Number(radiusPx),
            label ? String(label) : null,
            Boolean(normalized)
          ),
        false
      )
    : Promise.resolve(false);

export const clearHighlight = () =>
  OverlayNative?.clearHighlight
    ? safeCall(() => OverlayNative.clearHighlight(), undefined)
    : Promise.resolve(undefined);

export const showMascot = ({ x = 0.85, y = 0.72, sizeDp = 56, state = "idle", normalized = true } = {}) =>
  OverlayNative?.showMascot
    ? safeCall(
        () => OverlayNative.showMascot(Number(x), Number(y), Number(sizeDp), String(state), Boolean(normalized)),
        false
      )
    : Promise.resolve(false);

export const moveMascotTo = ({ x, y, durationMs = 450, tapPulse = true, normalized = true } = {}) =>
  OverlayNative?.moveMascotTo
    ? safeCall(
        () =>
          OverlayNative.moveMascotTo(
            Number(x),
            Number(y),
            Number(durationMs),
            Boolean(tapPulse),
            Boolean(normalized)
          ),
        false
      )
    : Promise.resolve(false);

export const hideMascot = () =>
  OverlayNative?.hideMascot
    ? safeCall(() => OverlayNative.hideMascot(), undefined)
    : Promise.resolve(undefined);

export const addOverlayStopListener = (callback) => {
  if (!OverlayNative?.addListener || typeof callback !== "function") return () => {};
  try {
    const sub = OverlayNative.addListener("onOverlayStopPressed", callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};

// --- Live Screen Snapshot (Vision Fallback) ---
export const hasScreenshotToFile = Boolean(ScreenshotNative?.captureScreenToFile);

export const captureScreenBase64 = ({ quality = 60, maxWidth = 720 } = {}) =>
  ScreenshotNative?.captureScreenBase64
    ? safeCall(
        () => ScreenshotNative.captureScreenBase64(Number(quality), Number(maxWidth)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const captureScreenToFile = ({ quality = 82, maxWidth = 1080 } = {}) =>
  ScreenshotNative?.captureScreenToFile
    ? safeCall(
        () => ScreenshotNative.captureScreenToFile(Number(quality), Number(maxWidth)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Long-Press & Drag Gestures ---
export const longPressAt = ({ x, y, durationMs = 700, normalized = true } = {}) =>
  GestureExtrasNative?.longPressAt
    ? safeCall(
        () => GestureExtrasNative.longPressAt(Number(x), Number(y), Number(durationMs), Boolean(normalized)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const drag = ({ startX, startY, endX, endY, durationMs = 600, normalized = true } = {}) =>
  GestureExtrasNative?.drag
    ? safeCall(
        () =>
          GestureExtrasNative.drag(
            Number(startX),
            Number(startY),
            Number(endX),
            Number(endY),
            Number(durationMs),
            Boolean(normalized)
          ),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Battery Optimization (re-exported from systemService.js) ---
export const isIgnoringBatteryOptimizations = sysIsIgnoringBatteryOptimizations;
export const requestIgnoreBatteryOptimizations = sysRequestIgnoreBatteryOptimizations;
