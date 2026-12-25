import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "flowos-offline-llm-settings";

const DEFAULT_SYSTEM_PROMPT = [
  "You are FlowOS, a concise, friendly AI voice companion.",
  "Reply in short, natural Hinglish or English (1–2 sentences max).",
  'Prefer returning strict JSON: {"reply":"...","emotion":"neutral"|"happy"|"curious"|"empathetic"|"playful"|"focused","avatarAction":"none"|"wave"|"nod"|"shrug"|"laugh"|"bow"}.',
].join(" ");

const DEFAULT_MODEL_URL =
  "https://huggingface.co/litert-community/LFM2.5-1.2B-Instruct/resolve/main/LFM2.5-1.2B-Instruct_int4.litertlm";
const GEMMA_E2B_URL =
  "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm";

let cachedSdk = undefined;
let llmInstance = null;
let loadedModelId = null;

/**
 * Lazy-loads react-native-litert-lm so older builds or Expo Go never crash on startup.
 */
const getLiteRtSdk = () => {
  if (cachedSdk !== undefined) return cachedSdk;
  try {
    cachedSdk = require("react-native-litert-lm");
  } catch (err) {
    console.warn("[offlineLlm] react-native-litert-lm unavailable:", err?.message);
    cachedSdk = null;
  }
  return cachedSdk;
};

export const OFFLINE_MODELS = [
  {
    id: "lfm2.5-1.2b-instruct",
    name: "LFM 2.5 1.2B Instruct",
    sizeLabel: "736 MB",
    url: DEFAULT_MODEL_URL,
  },
  {
    id: "gemma-4-e2b-it",
    name: "Gemma 4 E2B IT",
    sizeLabel: "2.58 GB",
    url: GEMMA_E2B_URL,
  },
];

export const DEFAULT_OFFLINE_MODEL_ID = OFFLINE_MODELS[0].id;

const getModelMeta = (modelId) => {
  const sdk = getLiteRtSdk();
  const base = OFFLINE_MODELS.find((m) => m.id === modelId) || OFFLINE_MODELS[0];
  if (!sdk) return base;
  if (base.id === "lfm2.5-1.2b-instruct" && sdk.LFM2_5_1_2B_INSTRUCT) {
    return { ...base, url: sdk.LFM2_5_1_2B_INSTRUCT };
  }
  if (base.id === "gemma-4-e2b-it" && sdk.GEMMA_4_E2B_IT) {
    return { ...base, url: sdk.GEMMA_4_E2B_IT };
  }
  return base;
};

const DEFAULT_SETTINGS = {
  offlineModeEnabled: false,
  selectedOfflineModelId: DEFAULT_OFFLINE_MODEL_ID,
  offlineModelDownloaded: false,
  offlineModelLocalPath: null,
};

const saveSettings = async (next) => {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn("[offlineLlm] Failed to save settings:", err?.message);
  }
  return next;
};

export const getOfflineSettings = async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const merged = { ...DEFAULT_SETTINGS, ...parsed };
    const sdk = getLiteRtSdk();
    const meta = getModelMeta(merged.selectedOfflineModelId);
    if (sdk?.ModelRegistry) {
      const cached = Boolean(sdk.ModelRegistry.isCached(meta.url));
      merged.offlineModelDownloaded = cached;
      if (cached) {
        merged.offlineModelLocalPath = sdk.ModelRegistry.getFilePath(meta.url);
      } else {
        merged.offlineModelLocalPath = null;
        merged.offlineModeEnabled = false;
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
};

export const setOfflineModeEnabled = async (enabled) => {
  const current = await getOfflineSettings();
  return saveSettings({ ...current, offlineModeEnabled: Boolean(enabled && current.offlineModelDownloaded) });
};

export const selectOfflineModel = async (modelId) => {
  const current = await getOfflineSettings();
  const meta = getModelMeta(modelId);
  const sdk = getLiteRtSdk();
  const cached = sdk?.ModelRegistry ? Boolean(sdk.ModelRegistry.isCached(meta.url)) : false;
  return saveSettings({
    ...current,
    selectedOfflineModelId: meta.id,
    offlineModelDownloaded: cached,
    offlineModelLocalPath: cached ? sdk.ModelRegistry.getFilePath(meta.url) : null,
    offlineModeEnabled: cached ? current.offlineModeEnabled : false,
  });
};

export const isOfflineModelLoaded = (modelId = null) =>
  Boolean(llmInstance && loadedModelId && (!modelId || loadedModelId === modelId));

/**
 * Downloads the selected .litertlm model via ModelRegistry with live progress (0..1).
 */
export const downloadOfflineModel = async (modelId, onProgress) => {
  const sdk = getLiteRtSdk();
  if (!sdk?.ModelRegistry) {
    throw new Error("LiteRT-LM native module is not available in this build. Rebuild the Android dev client first.");
  }
  const meta = getModelMeta(modelId);
  const localPath = await sdk.ModelRegistry.resolveModel(meta.url, {
    onProgress: (p) => {
      if (typeof onProgress === "function") {
        const clamped = Math.max(0, Math.min(1, Number(p) || 0));
        onProgress(clamped);
      }
    },
  });
  const current = await getOfflineSettings();
  await saveSettings({
    ...current,
    selectedOfflineModelId: meta.id,
    offlineModelDownloaded: true,
    offlineModelLocalPath: localPath,
  });
  return localPath;
};

/**
 * Unloads the engine if active, removes cached model file, and updates storage.
 */
export const deleteOfflineModel = async (modelId) => {
  const meta = getModelMeta(modelId);
  if (loadedModelId === meta.id) {
    await unloadOfflineModel();
  }
  const sdk = getLiteRtSdk();
  if (sdk?.ModelRegistry) {
    try {
      sdk.ModelRegistry.deleteFile(meta.url);
    } catch (err) {
      console.warn("[offlineLlm] deleteFile warning:", err?.message);
    }
  }
  const current = await getOfflineSettings();
  return saveSettings({
    ...current,
    offlineModelDownloaded: false,
    offlineModelLocalPath: null,
    offlineModeEnabled: false,
  });
};

/**
 * Creates and loads the LiteRT-LM engine for the selected downloaded model.
 */
export const ensureOfflineModelLoaded = async () => {
  const sdk = getLiteRtSdk();
  if (!sdk?.createLLM) {
    throw new Error("LiteRT-LM native module is not available in this build.");
  }
  const settings = await getOfflineSettings();
  const meta = getModelMeta(settings.selectedOfflineModelId);
  if (llmInstance && loadedModelId === meta.id) return llmInstance;

  const pathOrUrl = settings.offlineModelLocalPath || meta.url;
  if (!settings.offlineModelDownloaded) {
    throw new Error(`${meta.name} is not downloaded yet.`);
  }

  if (llmInstance) {
    await unloadOfflineModel();
  }

  const instance = sdk.createLLM();
  await instance.loadModel(pathOrUrl, {
    backend: "cpu",
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    maxContextTokens: 2048,
    maxOutputTokens: 160,
    temperature: 0.4,
  });
  llmInstance = instance;
  loadedModelId = meta.id;
  return llmInstance;
};

const parseReplyJson = (rawText) => {
  const cleaned = String(rawText || "").replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const tryParse = (str) => {
    const parsed = JSON.parse(str);
    return {
      reply: String(parsed?.reply || cleaned).trim(),
      emotion: String(parsed?.emotion || "neutral").toLowerCase(),
      avatarAction: String(parsed?.avatarAction || "none").toLowerCase(),
    };
  };
  try {
    return tryParse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try { return tryParse(match[0]); } catch { /* ignore */ }
    }
    return { reply: cleaned, emotion: "neutral", avatarAction: "none" };
  }
};

/**
 * Generates an on-device reply using react-native-litert-lm execute().
 */
export const generateOfflineReply = async (userText) => {
  const prompt = String(userText || "").trim();
  if (!prompt) return { reply: "", emotion: "neutral", avatarAction: "none" };
  const llm = await ensureOfflineModelLoaded();
  const raw = await llm.execute([{ type: "text", text: prompt }]);
  return parseReplyJson(raw);
};

/**
 * Unloads the active LiteRT-LM model to free device RAM.
 */
export const unloadOfflineModel = async () => {
  if (!llmInstance) return;
  const instance = llmInstance;
  llmInstance = null;
  loadedModelId = null;
  try {
    if (typeof instance.unload === "function") await instance.unload();
    else if (typeof instance.close === "function") await instance.close();
  } catch (err) {
    console.warn("[offlineLlm] unload warning:", err?.message);
  }
};
