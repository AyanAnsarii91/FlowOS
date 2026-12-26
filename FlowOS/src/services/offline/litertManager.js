import { buildLocalSystemPrompt, getLocalConfigSync, updateLocalConfig } from "./offlineModeStore";
import { parseLocalLlmOutput } from "./localActionParser";
import { recordModelStatus, startGenerationTrace } from "./localTelemetry";

const DEFAULT_LFM_URL =
  "https://huggingface.co/litert-community/LFM2.5-1.2B-Instruct/resolve/main/LFM2.5-1.2B-Instruct_int4.litertlm";
const DEFAULT_GEMMA_URL =
  "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm";

export const OFFLINE_MODELS = [
  {
    id: "lfm2.5-1.2b-instruct",
    name: "LFM 2.5 1.2B Instruct",
    format: "litertlm · int4",
    sizeMb: 736,
    sizeLabel: "736 MB",
    minRamGb: 4,
    recommended: true,
    note: "Best for Realme 12x (6 GB RAM) — fast & safe",
    url: DEFAULT_LFM_URL,
  },
  {
    id: "gemma-4-e2b-it",
    name: "Gemma 4 E2B IT",
    format: "litertlm · int4",
    sizeMb: 2580,
    sizeLabel: "2.58 GB",
    minRamGb: 8,
    recommended: false,
    note: "Heavy on 6 GB physical RAM — risk of Android OOM kill",
    url: DEFAULT_GEMMA_URL,
  },
];

let cachedSdk = undefined;
let llmInstance = null;
let loadedModelId = null;
let loadedBackend = "cpu";
let inFlightCancelRequested = false;

/** Lazy-loads react-native-litert-lm safely so older builds never crash. */
const getSdk = () => {
  if (cachedSdk !== undefined) return cachedSdk;
  try {
    cachedSdk = require("react-native-litert-lm");
  } catch (err) {
    console.warn("[litertManager] SDK unavailable:", err?.message);
    cachedSdk = null;
  }
  return cachedSdk;
};

export const isLiteRtAvailable = () => {
  const sdk = getSdk();
  return Boolean(sdk?.createLLM && sdk?.ModelRegistry);
};

export const getModelMeta = (modelId) => {
  const sdk = getSdk();
  const base = OFFLINE_MODELS.find((m) => m.id === modelId) || OFFLINE_MODELS[0];
  if (!sdk) return base;
  if (base.id === "lfm2.5-1.2b-instruct" && sdk.LFM2_5_1_2B_INSTRUCT) return { ...base, url: sdk.LFM2_5_1_2B_INSTRUCT };
  if (base.id === "gemma-4-e2b-it" && sdk.GEMMA_4_E2B_IT) return { ...base, url: sdk.GEMMA_4_E2B_IT };
  return base;
};

export const getDeviceRamInfo = () => {
  const sdk = getSdk();
  try {
    const dev = sdk?.tryGetDeviceInfo?.() || sdk?.getDeviceInfo?.() || null;
    const totalGb = dev?.totalMemoryBytes ? Number((dev.totalMemoryBytes / 1073741824).toFixed(1)) : 6.0;
    return {
      totalRamGb: totalGb,
      hasGpuDriver: Boolean(dev?.hasGpuDriver),
      soc: dev?.soc || "unknown",
    };
  } catch {
    return { totalRamGb: 6.0, hasGpuDriver: false, soc: "unknown" };
  }
};

export const getModelRamVerdict = (model) => {
  const ram = getDeviceRamInfo().totalRamGb;
  if (model.sizeMb >= 2000 && ram <= 6.5) {
    return { level: "critical", label: `Tight / OOM risk (${ram} GB RAM)` };
  }
  if (model.sizeMb >= 1400 && ram <= 6.5) {
    return { level: "tight", label: `Tight (${ram} GB RAM)` };
  }
  return { level: "safe", label: `Safe (${ram} GB RAM)` };
};

export const getDownloadedMap = () => {
  const sdk = getSdk();
  const map = {};
  for (const m of OFFLINE_MODELS) {
    const meta = getModelMeta(m.id);
    let cached = false;
    let path = null;
    try {
      if (sdk?.ModelRegistry) {
        cached = Boolean(sdk.ModelRegistry.isCached(meta.url));
        if (cached) path = sdk.ModelRegistry.getFilePath(meta.url);
      }
    } catch { /* ignore */ }
    map[m.id] = { cached, path };
  }
  return map;
};

export const isModelLoaded = (modelId = null) =>
  Boolean(llmInstance && loadedModelId && (!modelId || loadedModelId === modelId));

export const getLoadedInfo = () => ({
  loaded: Boolean(llmInstance && loadedModelId),
  modelId: loadedModelId,
  backend: loadedBackend,
});

export const downloadOfflineModel = async (modelId, onProgress) => {
  const sdk = getSdk();
  if (!sdk?.ModelRegistry) {
    throw new Error("LiteRT-LM native module is not compiled in this APK.");
  }
  const meta = getModelMeta(modelId);
  const path = await sdk.ModelRegistry.resolveModel(meta.url, {
    onProgress: (p) => onProgress?.(Math.max(0, Math.min(1, Number(p) || 0))),
  });
  await updateLocalConfig({ selectedModelId: meta.id });
  return path;
};

export const deleteOfflineModel = async (modelId) => {
  const meta = getModelMeta(modelId);
  if (loadedModelId === meta.id) await unloadOfflineModel();
  const sdk = getSdk();
  if (sdk?.ModelRegistry) {
    try { sdk.ModelRegistry.deleteFile(meta.url); } catch { /* ignore */ }
  }
};

export const unloadOfflineModel = async () => {
  if (!llmInstance) return;
  const inst = llmInstance;
  llmInstance = null;
  loadedModelId = null;
  try {
    if (typeof inst.unload === "function") await inst.unload();
    else if (typeof inst.close === "function") inst.close();
  } catch (err) {
    console.warn("[litertManager] unload warning:", err?.message);
  }
  recordModelStatus({ loadState: "unloaded", loadTimeMs: 0, liveTokPerSec: 0 });
};

export const loadSelectedModel = async (overrideModelId = null) => {
  const sdk = getSdk();
  if (!sdk?.createLLM) throw new Error("LiteRT-LM native binding unavailable in this build.");
  const cfg = getLocalConfigSync();
  const targetId = overrideModelId || cfg.selectedModelId;
  const meta = getModelMeta(targetId);
  const cached = Boolean(sdk.ModelRegistry?.isCached(meta.url));
  if (!cached) throw new Error(`${meta.name} is not downloaded yet.`);
  const localPath = sdk.ModelRegistry.getFilePath(meta.url);

  if (llmInstance && loadedModelId === meta.id && loadedBackend === cfg.backend) {
    return llmInstance;
  }
  if (llmInstance) await unloadOfflineModel();

  recordModelStatus({
    loadState: "loading",
    modelName: meta.name,
    modelFormat: meta.format,
    modelSizeMb: meta.sizeMb,
    backend: cfg.backend,
    contextMax: Number(cfg.contextLength) || 2048,
  });

  const t0 = Date.now();
  try {
    const inst = sdk.createLLM({ enableMemoryTracking: true });
    let chosenBackend = cfg.backend || "cpu";
    try {
      const info = await sdk.inspectModel?.(localPath);
      if (info && sdk.recommendBackend && !cfg.backend) {
        chosenBackend = sdk.recommendBackend(info)?.backend || "cpu";
      }
    } catch { /* fallback to requested backend */ }

    await inst.loadModel(localPath, {
      backend: chosenBackend,
      systemPrompt: buildLocalSystemPrompt(cfg),
      maxContextTokens: Number(cfg.contextLength) || 2048,
      maxOutputTokens: Number(cfg.maxTokens) || 160,
      temperature: typeof cfg.temperature === "number" ? cfg.temperature : 0.4,
      topK: Number(cfg.topK) || 40,
      topP: typeof cfg.topP === "number" ? cfg.topP : 0.9,
      numThreads: Number(cfg.numThreads) || 4,
      exactStats: true,
    });

    if (typeof inst.setMemoryWarningCallback === "function") {
      inst.setMemoryWarningCallback((level, usage) => {
        recordModelStatus({
          isLowMemory: level === "critical" || Boolean(usage?.isLowMemory),
          freeRamMb: usage?.availableMemoryBytes ? Math.round(usage.availableMemoryBytes / 1048576) : null,
        });
        if (level === "critical") unloadOfflineModel().catch(() => {});
      });
    }

    llmInstance = inst;
    loadedModelId = meta.id;
    loadedBackend = chosenBackend;
    const loadTimeMs = Date.now() - t0;
    const mem = (() => { try { return inst.getMemoryUsage?.(); } catch { return null; } })();
    recordModelStatus({
      loadState: "ready",
      loadTimeMs,
      backend: chosenBackend,
      freeRamMb: mem?.availableMemoryBytes ? Math.round(mem.availableMemoryBytes / 1048576) : null,
      isLowMemory: Boolean(mem?.isLowMemory),
    });
    console.log(`[litertManager] loaded model=${meta.name} backend=${chosenBackend} load_ms=${loadTimeMs}`);
    return inst;
  } catch (err) {
    recordModelStatus({ loadState: "error" });
    throw err;
  }
};

/**
 * Cancels in-flight generation immediately via resetConversation(undefined, systemPrompt)
 * since LiteRT-LM exposes no separate abort() method. Re-applies compact system prompt safely.
 */
export const cancelLocalGeneration = () => {
  if (!llmInstance) return;
  inFlightCancelRequested = true;
  try {
    llmInstance.resetConversation(undefined, buildLocalSystemPrompt(getLocalConfigSync()));
  } catch { /* safe ignore */ }
};

export const generateStreamingReply = async (userText, { onToken, sttMs = 0, intentMs = 0, mode = "offline_only" } = {}) => {
  const prompt = String(userText || "").trim();
  if (!prompt) return { reply: "", emotion: "neutral", avatarAction: "none", action: null, stopReason: "empty" };

  inFlightCancelRequested = false;
  const cfg = getLocalConfigSync();
  const llm = await loadSelectedModel();
  const trace = startGenerationTrace();
  let raw = "";
  let stopReason = "eos";

  try {
    raw = await llm.execute(
      [{ type: "text", text: prompt }],
      (tok, done) => {
        if (tok && !done) {
          trace.onToken(tok);
          onToken?.(tok);
        }
      },
      { maxOutputTokens: Number(cfg.maxTokens) || 160 }
    );
  } catch (err) {
    if (inFlightCancelRequested || /INFERENCE_CANCELLED/i.test(String(err?.message || ""))) {
      stopReason = "barge_in";
    } else {
      stopReason = "error";
      trace.finish({ stopReason, sttMs, intentMs, mode });
      throw err;
    }
  }

  let stats = null;
  let memory = null;
  let contextUsed = null;
  try { stats = llm.getStats?.() || null; } catch { /* ignore */ }
  try { memory = llm.getMemoryUsage?.() || null; } catch { /* ignore */ }
  try { contextUsed = llm.getContextTokenCount?.(); } catch { /* ignore */ }
  if (stopReason === "eos" && stats?.completionTokens >= (Number(cfg.maxTokens) || 160)) {
    stopReason = "max_tokens";
  }

  const turn = trace.finish({
    stats,
    memory,
    contextUsed,
    contextMax: Number(cfg.contextLength) || 2048,
    stopReason,
    sttMs,
    intentMs,
    mode,
  });

  const parsed = parseLocalLlmOutput(raw);
  return { ...parsed, telemetry: turn, stopReason };
};

export const runLocalSpeedBenchmark = async (onToken) => {
  const prompt = "Say hello in one short friendly Hinglish sentence.";
  const res = await generateStreamingReply(prompt, { onToken, mode: "benchmark" });
  const tps = res?.telemetry?.tokPerSec || 0;
  const rating = tps >= 18 ? "Excellent" : tps >= 10 ? "Smooth" : tps >= 5 ? "Usable" : "Slow";
  return { ...res, rating };
};
