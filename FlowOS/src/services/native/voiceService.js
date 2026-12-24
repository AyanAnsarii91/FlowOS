import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeVoice =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowVoice")
    : null;

export const isNativeVoiceAvailable = () =>
  Boolean(NativeVoice?.startVoiceService);

export const startVoiceService = async ({ serverUrl, token = "", sessionDurationMs = 30 * 60 * 1000 }) => {
  if (!NativeVoice?.startVoiceService) return false;
  try {
    return Boolean(await NativeVoice.startVoiceService({ serverUrl, token, sessionDurationMs }));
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

export const addVoiceListener = (eventName, callback) => {
  if (!NativeVoice?.addListener) return { remove: () => {} };
  try {
    return NativeVoice.addListener(eventName, callback);
  } catch {
    return { remove: () => {} };
  }
};
