/**
 * Single decoupled STT selector for offlineTurnLoop.js (prevents circular imports
 * between sherpaStreamingStt.js and sherpaVoiceEngine.js).
 * Guarantees at most ONE STT engine stays loaded in 6 GB RAM at any time.
 */
import { getLocalConfigSync } from "./offlineModeStore";
import { getInstalledModelPath } from "../sherpa/localVoiceModelManager";
import { isSherpaNativeAvailable } from "../sherpa/sherpaAvailability";
import {
  captureAndStreamEn,
  finishActiveStreamingStt,
  stopActiveStreamingStt,
  unloadStreamingStt,
  warmStreamingSttEngine,
} from "../sherpa/sherpaStreamingStt";
import {
  captureAndTranscribePcm,
  finishActivePcmCapture,
  stopActivePcmCapture,
  unloadNeuralStt,
  warmSttEngine,
} from "../sherpa/sherpaVoiceEngine";
import { listenOnceOffline, stopOfflineStt } from "../voice/localSttService";
import { isWhisperHallucination } from "../voice/pcmVadHelper";

const STREAMING_MODEL_ID = "streaming-zipformer-en-20m";
const WHISPER_FALLBACK_ID = "whisper-tiny";

let activeBackend = "none"; // "sherpa_stream_en" | "sherpa_whisper" | "android_offline_stt"
let cachedResolvedStt = null;
let loggedSttModeOnce = false;

export const getActiveOfflineSttMode = () => activeBackend;

export const resetResolvedSttCache = () => {
  cachedResolvedStt = null;
  loggedSttModeOnce = false;
};

export const resolvePreferredSttEngine = async (voiceModels = null, forceRefresh = false) => {
  const vm = voiceModels || getLocalConfigSync().voiceModels || {};
  const lang = vm.sttLanguage || "auto";
  const selectedId = vm.sttModelId || WHISPER_FALLBACK_ID;
  const key = `${lang}|${selectedId}`;
  if (!forceRefresh && cachedResolvedStt && cachedResolvedStt.key === key) {
    return cachedResolvedStt;
  }

  let picked = { engine: "android_offline_stt", modelId: "system", reason: "sherpa_unavailable" };
  if (isSherpaNativeAvailable()) {
    const wantsStream = selectedId === STREAMING_MODEL_ID || lang === "en";
    const streamPath = wantsStream && lang !== "hi" ? await getInstalledModelPath(STREAMING_MODEL_ID) : null;
    if (streamPath) {
      picked = { engine: "sherpa_stream_en", modelId: STREAMING_MODEL_ID, reason: selectedId === STREAMING_MODEL_ID ? "explicit_stream_selected" : "lang_en_stream_installed" };
    } else {
      const whisperId = selectedId === STREAMING_MODEL_ID ? WHISPER_FALLBACK_ID : selectedId;
      const whisperPath = await getInstalledModelPath(whisperId);
      if (whisperPath) {
        picked = { engine: "sherpa_whisper", modelId: whisperId, reason: lang === "en" ? "stream_not_downloaded" : `lang_${lang}_whisper` };
      } else {
        const anyStream = await getInstalledModelPath(STREAMING_MODEL_ID);
        if (anyStream && lang !== "hi") {
          picked = { engine: "sherpa_stream_en", modelId: STREAMING_MODEL_ID, reason: "only_stream_installed" };
        } else {
          picked = { engine: "android_offline_stt", modelId: "system", reason: "no_sherpa_stt_downloaded" };
        }
      }
    }
  }
  cachedResolvedStt = { ...picked, key };
  activeBackend = picked.engine;
  if (!loggedSttModeOnce) {
    loggedSttModeOnce = true;
    console.log(`[offline:stt_mode] active=${picked.engine} model=${picked.modelId} reason=${picked.reason}`);
  }
  return cachedResolvedStt;
};

/** Pre-warms the exact active STT engine during BOOT_WARMING (zero cold Turn 1 inside follow-up window). */
export const warmPreferredOfflineStt = async () => {
  const vm = getLocalConfigSync().voiceModels || {};
  const picked = await resolvePreferredSttEngine(vm, true);
  if (picked.engine === "sherpa_stream_en") {
    await unloadNeuralStt();
    return warmStreamingSttEngine(picked.modelId);
  }
  if (picked.engine === "sherpa_whisper") {
    await unloadStreamingStt();
    return warmSttEngine(picked.modelId, vm.sttLanguage || "auto");
  }
  return false;
};

export const captureOfflineStt = async ({ onPartial = null } = {}) => {
  const vm = getLocalConfigSync().voiceModels || {};
  const picked = await resolvePreferredSttEngine(vm);
  activeBackend = picked.engine;

  if (picked.engine === "sherpa_stream_en") {
    await unloadNeuralStt();
    const res = await captureAndStreamEn({
      modelId: picked.modelId,
      modelType: "transducer",
      onPartial,
    });
    if (res?.ok && isWhisperHallucination(res.text)) {
      return { ...res, ok: false, text: "", filtered: true, reason: "non_speech_artifact" };
    }
    return { ...res, filtered: false };
  }

  if (picked.engine === "sherpa_whisper") {
    if (activeBackend === "sherpa_stream_en") await unloadStreamingStt();
    const res = await captureAndTranscribePcm({
      modelId: picked.modelId,
      language: vm.sttLanguage || "auto",
      maxMs: 8000,
      silenceMs: 480,
    });
    const rawText = String(res?.text || "").trim();
    const isNoise = Boolean(res?.ok && rawText && isWhisperHallucination(rawText));
    return {
      ok: Boolean(res?.ok && rawText && !isNoise),
      aborted: Boolean(res?.aborted),
      filtered: isNoise,
      sttSrc: "sherpa_whisper",
      recordMs: Number(res?.recordMs) || 0,
      speechStartMs: Number(res?.speechStartMs) || 0,
      speechEndMs: Number(res?.speechEndMs) || 0,
      sttMs: Number(res?.sttMs) || 0,
      trimPct: Number(res?.trimPct) || 0,
      deduped: Boolean(res?.deduped),
      endpoint: Boolean(res?.ok && !isNoise),
      text: isNoise ? "" : rawText,
      reason: isNoise ? "non_speech_artifact" : (res?.reason || ""),
    };
  }

  await unloadStreamingStt();
  await unloadNeuralStt();
  const t0 = Date.now();
  const res = await listenOnceOffline();
  const recMs = Number(res?.sttMs) || Date.now() - t0;
  return {
    ok: Boolean(res?.ok && res?.text),
    aborted: false,
    sttSrc: "android_offline_stt",
    recordMs: recMs,
    speechStartMs: t0,
    speechEndMs: Date.now(),
    sttMs: 0,
    trimPct: 0,
    deduped: false,
    endpoint: Boolean(res?.ok),
    text: String(res?.text || "").trim(),
    reason: res?.reason || "",
  };
};

/** Manual tap-to-stop (0ms trailing wait) on whichever STT capture is active. */
export const finishActiveOfflineCapture = () =>
  finishActiveStreamingStt() || finishActivePcmCapture();

/** Immediate barge-in cancel (no finalize wait) across all STT backends. */
export const stopActiveOfflineCapture = async () => {
  await Promise.all([
    stopActiveStreamingStt(),
    stopActivePcmCapture(),
    stopOfflineStt(),
  ]);
};

export const unloadAllOfflineStt = async () => {
  await Promise.all([unloadStreamingStt(), unloadNeuralStt()]);
};
