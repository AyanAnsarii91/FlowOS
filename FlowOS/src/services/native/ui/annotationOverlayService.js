import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const OverlayNative = Platform.OS === "android" ? requireOptionalNativeModule("FlowOverlay") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch { return fallback; }
};

/** Renders non-touchable circle/box/arrow/label annotations over any app. */
export const showAnnotations = (shapes = []) =>
  OverlayNative?.showAnnotations
    ? safeCall(() => OverlayNative.showAnnotations(JSON.stringify(Array.isArray(shapes) ? shapes : [])), false)
    : Promise.resolve(false);

/** Animates a Skydive-style virtual pointer from (fromX, fromY) to (toX, toY). */
export const animatePointer = (fromX, fromY, toX, toY, { durationMs = 480, showTapRipple = true, normalized = true } = {}) =>
  OverlayNative?.animatePointer
    ? safeCall(() => OverlayNative.animatePointer(Number(fromX), Number(fromY), Number(toX), Number(toY), Number(durationMs), Boolean(showTapRipple), Boolean(normalized)), false)
    : Promise.resolve(false);

/** Shows a top countdown banner before executing a sensitive action. */
export const showActionPauseBanner = (text = "Acting soon…", countdownMs = 4000) =>
  OverlayNative?.showActionPauseBanner
    ? safeCall(() => OverlayNative.showActionPauseBanner(String(text), Number(countdownMs)), false)
    : Promise.resolve(false);

/** Clears all active annotations, virtual pointer, and pause banner immediately. */
export const clearAnnotations = () =>
  OverlayNative?.clearAnnotations
    ? safeCall(() => OverlayNative.clearAnnotations(), undefined)
    : Promise.resolve(undefined);
