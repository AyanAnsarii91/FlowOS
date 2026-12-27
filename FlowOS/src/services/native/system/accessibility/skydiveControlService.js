import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const AccNative = Platform.OS === "android" ? requireOptionalNativeModule("FlowAccessibility") : null;

const safeListen = (eventName, cb) => {
  if (!AccNative?.addListener || typeof cb !== "function") return () => {};
  try {
    const sub = AccNative.addListener(eventName, cb);
    return () => { try { sub?.remove?.(); } catch { /* safe ignore */ } };
  } catch { return () => {}; }
};

/** Fires when the user double-taps Volume Down within 500ms (instant panic stop). */
export const addPanicStopListener = (cb) => safeListen("onPanicStop", cb);

/** Debounced (400ms) foreground window change listener for proactive screen cues. */
export const addWindowChangedListener = (cb) => safeListen("onWindowChanged", cb);

/** Fires when the user physically touches/scrolls outside an automated gesture (yield signal). */
export const addUserTouchOverrideListener = (cb) => safeListen("onUserTouchOverride", cb);

/** Tap with GestureResultCallback (completed/cancelled) and clamped durationMs (40..400ms). */
export const tapAtWithResult = async (x, y, durationMs = 100) => {
  if (!AccNative?.tapAtWithResult) return { ok: false, completed: false, cancelled: false, reason: "native_unavailable" };
  try {
    return await AccNative.tapAtWithResult(Number(x), Number(y), Number(durationMs));
  } catch (err) {
    return { ok: false, completed: false, cancelled: false, reason: err?.message || "native_error" };
  }
};

/** Returns screen dimensions, displayCutout flag & safe-area inset rects. */
export const getDisplayInsets = async () => {
  if (!AccNative?.getDisplayInsets) return { width: 0, height: 0, hasCutout: false, insets: { top: 0, bottom: 0, left: 0, right: 0 } };
  try { return await AccNative.getDisplayInsets(); }
  catch { return { width: 0, height: 0, hasCutout: false, insets: { top: 0, bottom: 0, left: 0, right: 0 } }; }
};

/** Atomic frame + UI tree + display insets snapshot (graceful tree-only fallback < API 30). */
export const captureFrameAndTree = async ({ maxNodes = 120, quality = 50, maxWidth = 540 } = {}) => {
  if (!AccNative?.captureFrameAndTree) return { ok: false, base64: "", tree: "[]", reason: "native_unavailable" };
  try { return await AccNative.captureFrameAndTree(Number(maxNodes), Number(quality), Number(maxWidth)); }
  catch (err) { return { ok: false, base64: "", tree: "[]", reason: err?.message || "native_error" }; }
};

/** Explicit pasteText alias using ACTION_SET_TEXT -> Clipboard + ACTION_PASTE fallback. */
export const pasteText = async (text) => {
  if (AccNative?.pasteText) {
    try { return Boolean(await AccNative.pasteText(String(text || ""))); }
    catch { return false; }
  }
  return typeTextWithClipboardFallback(text);
};

/** Two-finger pinch gesture centered at (cx, cy). */
export const pinch = async (cx, cy, startDist = 120, endDist = 360, durationMs = 320) => {
  if (!AccNative?.pinch) return false;
  try { return await AccNative.pinch(Number(cx), Number(cy), Number(startDist), Number(endDist), Number(durationMs)); }
  catch { return false; }
};

/** Types text via ACTION_SET_TEXT with Clipboard + ACTION_PASTE fallback. */
export const typeTextWithClipboardFallback = async (text) => {
  if (!AccNative?.typeTextWithClipboardFallback) return false;
  try { return await AccNative.typeTextWithClipboardFallback(String(text || "")); }
  catch { return false; }
};

/** Structured accessibility node search returning parsed array. */
export const findNodes = async (query = "", maxResults = 25) => {
  if (!AccNative?.findNodes) return [];
  try {
    const raw = await AccNative.findNodes(String(query || ""), Number(maxResults));
    return JSON.parse(raw || "[]");
  } catch { return []; }
};

/** Triggers IME Enter / Search / Done / Send submit action on focused input. */
export const performImeAction = async () => {
  if (!AccNative?.performImeAction) return false;
  try { return await AccNative.performImeAction(); }
  catch { return false; }
};

/** JS/overlay fallback panic stop (clears annotations + emits onPanicStop). */
export const triggerPanicStop = async () => {
  if (!AccNative?.triggerPanicStop) return { ok: false, reason: "native_unavailable" };
  try { return await AccNative.triggerPanicStop(); }
  catch { return { ok: false }; }
};
