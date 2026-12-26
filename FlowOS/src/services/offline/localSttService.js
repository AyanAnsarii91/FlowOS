import { PermissionsAndroid, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

import { getLocalConfigSync } from "./offlineModeStore";
import { getInstalledModelPath } from "./localVoiceModelManager";
import { isSherpaAvailable, transcribeOfflineWav, unloadNeuralStt } from "./sherpaVoiceEngine";

const NativeOfflineStt =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowOfflineStt") : null;

/**
 * Unified Offline STT Adapter:
 * 1. Primary: sherpa-onnx Whisper multilingual (int8) via recorded WAV
 * 2. Zero-download backup: FlowOfflineSttModule (Android SpeechRecognizer EXTRA_PREFER_OFFLINE)
 */
export const getOfflineSttStatus = () => {
  if (isSherpaAvailable()) {
    const vm = getLocalConfigSync().voiceModels || {};
    return {
      available: true,
      engine: "sherpa_whisper",
      modelId: vm.sttModelId || "whisper-tiny",
      language: vm.sttLanguage || "auto",
      label: `sherpa-onnx Whisper ready (${vm.sttLanguage || "auto"})`,
    };
  }
  if (NativeOfflineStt?.startListening) {
    return {
      available: true,
      engine: "android_offline_stt",
      label: "Android Offline SpeechRecognizer ready (zero-download backup)",
    };
  }
  return {
    available: false,
    engine: "none",
    label: "Requires updated dev build for offline mic (sherpa-onnx / FlowOfflineStt)",
  };
};

export const ensureOfflineMicPermission = async () => {
  if (Platform.OS !== "android") return true;
  try {
    const has = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (has) return true;
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
};

export const listenOnceOffline = async (languageOverride = null) => {
  if (!NativeOfflineStt?.startListening) {
    return { ok: false, reason: "offline_stt_not_compiled", text: "", sttMs: 0 };
  }
  const granted = await ensureOfflineMicPermission();
  if (!granted) return { ok: false, reason: "mic_permission_denied", text: "", sttMs: 0 };
  const lang = languageOverride || getLocalConfigSync().voiceModels?.sttLanguage || "en-IN";
  const t0 = Date.now();
  try {
    const res = await NativeOfflineStt.startListening(lang);
    return {
      ok: Boolean(res?.ok && res?.text),
      text: String(res?.text || "").trim(),
      reason: res?.reason || "",
      sttMs: Date.now() - t0,
    };
  } catch (err) {
    return { ok: false, reason: err?.message || "stt_error", text: "", sttMs: Date.now() - t0 };
  }
};

export const transcribeRecordingOffline = async (wavUri) => {
  if (!wavUri) return { ok: false, reason: "missing_wav", text: "", sttMs: 0 };
  const vm = getLocalConfigSync().voiceModels || {};
  const modelId = vm.sttModelId || "whisper-tiny";
  const installed = await getInstalledModelPath(modelId);
  if (!installed) {
    return { ok: false, reason: "stt_model_not_downloaded", text: "", sttMs: 0 };
  }
  return await transcribeOfflineWav(wavUri, modelId, vm.sttLanguage || "auto");
};

export const stopOfflineStt = async () => {
  try { await NativeOfflineStt?.stopListening?.(); } catch { /* safe ignore */ }
  await unloadNeuralStt();
};
