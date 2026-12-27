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
