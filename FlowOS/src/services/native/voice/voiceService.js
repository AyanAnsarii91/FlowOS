import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeVoice =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowVoice")
    : null;
const NativeTtsFallback =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowTtsFallback")
    : null;

export const isNativeVoiceAvailable = () =>
  Boolean(NativeVoice?.startVoiceService);

export const startVoiceService = async ({ serverUrl, token = "", sessionDurationMs = 30 * 60 * 1000, skipTts, ttsLang }) => {
  if (!NativeVoice?.startVoiceService) return false;
  try {
    const cfg = { serverUrl, token, sessionDurationMs };
    if (typeof skipTts === "boolean") cfg.skipTts = skipTts;
    if (ttsLang) cfg.ttsLang = String(ttsLang);
    return Boolean(await NativeVoice.startVoiceService(cfg));
  } catch (err) {
    console.warn("[FlowVoice] start failed:", err?.message || String(err));
    return false;
  }
};

export const stopVoiceService = async () => {
  if (!NativeVoice?.stopVoiceService) return;
  try {
    await NativeVoice.stopVoiceService();
  } catch (err) {
    console.warn("[FlowVoice] stop failed:", err?.message || String(err));
  }
};

export const isVoiceServiceRunning = async () => {
  if (!NativeVoice?.isVoiceServiceRunning) return false;
  try {
    return Boolean(await NativeVoice.isVoiceServiceRunning());
  } catch {
    return false;
  }
};

/**
 * Safely sends a JSON control frame (e.g. pending_action / reel_end_prompt) over the
 * active native live-voice WebSocket. No-op returning false on older APK builds.
 */
export const sendControlFrame = async (payload) => {
  if (!NativeVoice?.sendControlFrame || payload == null) return false;
  try {
    const json = typeof payload === "string" ? payload : JSON.stringify(payload);
    return Boolean(await NativeVoice.sendControlFrame(json));
  } catch (err) {
    console.warn("[FlowVoice] sendControlFrame error:", err?.message || String(err));
    return false;
  }
};

/**
 * Stops native MediaPlayer reply playback cleanly so JS expo-audio never overlaps.
 * Safe no-op returning false on older APK builds.
 */
export const stopNativeSpeech = async () => {
  if (!NativeVoice?.stopReplyPlayback) return false;
  try {
    return Boolean(await NativeVoice.stopReplyPlayback());
  } catch {
    return false;
  }
};

export const addVoiceListener = (eventName, callback) => {
  if (!NativeVoice?.addListener) return { remove: () => {} };
  try {
    return NativeVoice.addListener(eventName, callback);
  } catch {
    return { remove: () => {} };
  }
};

// --- Offline Android TextToSpeech Fallback ---
export const speakFallback = async (text = "", lang = "hi-IN") => {
  if (!NativeTtsFallback?.speakFallback) {
    return { ok: false, reason: "native_unavailable" };
  }
  try {
    return await NativeTtsFallback.speakFallback(String(text), String(lang));
  } catch (err) {
    console.warn("[FlowTtsFallback] speakFallback error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "error" };
  }
};

export const stopFallback = async () => {
  if (!NativeTtsFallback?.stopFallback) return { ok: true };
  try {
    return await NativeTtsFallback.stopFallback();
  } catch {
    return { ok: false };
  }
};

export const isTtsAvailable = async () => {
  if (!NativeTtsFallback?.isTtsAvailable) {
    return { ok: false, available: false };
  }
  try {
    return await NativeTtsFallback.isTtsAvailable();
  } catch {
    return { ok: false, available: false };
  }
};
