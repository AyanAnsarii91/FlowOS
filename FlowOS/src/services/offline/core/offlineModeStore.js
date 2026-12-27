import AsyncStorage from "@react-native-async-storage/async-storage";
import { buildPlainVoiceSystemPrompt } from "../llm/localVoiceProfile";

const STORAGE_KEY = "flowos-offline-engine-config-v1";

export const ENGINE_MODES = ["cloud", "hybrid_auto", "offline_only"];
export const PERSONA_STYLES = {
  concise: "Reply in 1 short spoken sentence (under 14 words).",
  friendly: "Reply warmly in 1 short natural spoken sentence (under 14 words).",
  coder: "Reply technically and directly in 1 short spoken sentence (under 14 words).",
};

export const DEFAULT_LOCAL_CONFIG = {
  engineMode: "cloud", // "cloud" | "hybrid_auto" | "offline_only"
  selectedModelId: "lfm2.5-1.2b-instruct",
  backend: "cpu", // "cpu" | "gpu" | "npu" (validated against device/model at load)
  temperature: 0.4,
  topK: 40,
  topP: 0.9,
  maxTokens: 28,
  contextLength: 2048,
  numThreads: 4,
  personaStyle: "concise",
  autoLoadOnOffline: true,
  systemPromptOverride: "",
  tts: {
    voiceId: "",
    language: "en-IN",
    rate: 0.98,
    pitch: 1.0,
    volume: 1.0,
    speakMode: "auto", // "auto" | "force_local" | "cloud_only"
  },
  voiceModels: {
    voicePair: "male", // "male" | "female"
    hindiVoiceId: "hi_IN-rohan-medium",
    englishVoiceId: "en_US-ryan-medium",
    sttModelId: "whisper-tiny",
    sttLanguage: "auto", // "auto" | "hi" | "en"
    useDevanagariHint: true,
  },
};

let cachedConfig = {
  ...DEFAULT_LOCAL_CONFIG,
  tts: { ...DEFAULT_LOCAL_CONFIG.tts },
  voiceModels: { ...DEFAULT_LOCAL_CONFIG.voiceModels },
};
let hydrated = false;
let runtimeVoiceCaps = null; // { hasHi: boolean, hasEn: boolean } | null
const listeners = new Set();

export const setRuntimeVoiceCaps = (caps) => {
  if (!caps || typeof caps !== "object") { runtimeVoiceCaps = null; return; }
  runtimeVoiceCaps = { hasHi: Boolean(caps.hasHi), hasEn: Boolean(caps.hasEn) };
};

export const getRuntimeVoiceCaps = () =>
  runtimeVoiceCaps ? { ...runtimeVoiceCaps } : { hasHi: false, hasEn: false };

const notify = () => {
  const snap = getLocalConfigSync();
  listeners.forEach((cb) => {
    try { cb(snap); } catch { /* safe ignore */ }
  });
};

export const getLocalConfigSync = () => ({
  ...cachedConfig,
  tts: { ...(cachedConfig.tts || DEFAULT_LOCAL_CONFIG.tts) },
  voiceModels: { ...(cachedConfig.voiceModels || DEFAULT_LOCAL_CONFIG.voiceModels) },
});

/** Synchronous zero-latency mode read for companion AI endpoint checks. */
export const getEngineModeSync = () => cachedConfig.engineMode || "cloud";
export const isOfflineOnlySync = () => cachedConfig.engineMode === "offline_only";
export const isHybridAutoSync = () => cachedConfig.engineMode === "hybrid_auto";

const AI_CLOUD_ENDPOINT_RE = /(?:^|\/)(?:api\/assistant\/(?:narrate|proactive|ask|audio)|api\/vision\/(?:ask|locate)|ws\/live-voice)(?:$|\?|\/)/i;

/**
 * Returns true ONLY for cloud AI Companion brain/voice/vision endpoints.
 * NEVER matches /api/auth/*, /health, /api/profile/*, /api/memory/*, or model downloads.
 */
export const isAiCloudEndpoint = (urlOrLabel = "") => {
  const s = String(urlOrLabel || "").trim();
  if (!s) return false;
  if (s === "FlowVoiceService_WS") return true;
  return AI_CLOUD_ENDPOINT_RE.test(s);
};

export const subscribeLocalConfig = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const hydrateLocalConfig = async () => {
  if (hydrated) return getLocalConfigSync();
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      cachedConfig = {
        ...DEFAULT_LOCAL_CONFIG,
        ...parsed,
        engineMode: ENGINE_MODES.includes(parsed?.engineMode) ? parsed.engineMode : "cloud",
        tts: { ...DEFAULT_LOCAL_CONFIG.tts, ...(parsed?.tts || {}) },
        voiceModels: { ...DEFAULT_LOCAL_CONFIG.voiceModels, ...(parsed?.voiceModels || {}) },
      };
    }
  } catch {
    // Keep defaults safely
  }
  hydrated = true;
  notify();
  return getLocalConfigSync();
};

export const updateLocalConfig = async (patch = {}) => {
  const next = {
    ...cachedConfig,
    ...patch,
    tts: patch.tts ? { ...cachedConfig.tts, ...patch.tts } : { ...cachedConfig.tts },
    voiceModels: patch.voiceModels
      ? { ...cachedConfig.voiceModels, ...patch.voiceModels }
      : { ...cachedConfig.voiceModels },
  };
  if (!ENGINE_MODES.includes(next.engineMode)) next.engineMode = "cloud";
  cachedConfig = next;
  hydrated = true;
  notify();
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cachedConfig));
  } catch (err) {
    console.warn("[offlineStore] save failed:", err?.message);
  }
  return getLocalConfigSync();
};

export const buildLocalSystemPrompt = (cfg = cachedConfig) =>
  buildPlainVoiceSystemPrompt({
    hasHi: Boolean(runtimeVoiceCaps?.hasHi),
    hasEn: Boolean(runtimeVoiceCaps?.hasEn),
    personaStyle: cfg?.personaStyle || "concise",
    customOverride: cfg?.systemPromptOverride || "",
    modelId: cfg?.selectedModelId || "",
  });
