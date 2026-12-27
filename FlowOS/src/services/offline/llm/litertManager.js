import { buildLocalSystemPrompt, getLocalConfigSync, getRuntimeVoiceCaps, updateLocalConfig } from "../core/offlineModeStore";
import { parseLocalLlmOutput } from "./localActionParser";
import {
  getVoiceTokenBudget,
  inferMoodFromText,
  sanitizeVoiceStreamText,
  trimToCompleteSentence,
} from "./localVoiceProfile";
import {
  checkAndResolveSafeBackend,
  markGpuProbeStarted,
  markGpuProbeSucceeded,
  saveBackendBenchmark,
} from "./llmBackendGuard";
import { getTelemetrySnapshot, recordModelStatus, startGenerationTrace } from "../core/localTelemetry";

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
let loadedSystemPrompt = "";
let inFlightCancelRequested = false;
let inFlightLoadPromise = null;
let inFlightLoadKey = null;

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

export const loadSelectedModel = async (overrideModelId = null, overrideBackend = null) => {
  const sdk = getSdk();
  if (!sdk?.createLLM) throw new Error("LiteRT-LM native binding unavailable in this build.");
  const cfg = getLocalConfigSync();
  const targetId = overrideModelId || cfg.selectedModelId;
  const meta = getModelMeta(targetId);
  const cached = Boolean(sdk.ModelRegistry?.isCached(meta.url));
  if (!cached) throw new Error(`${meta.name} is not downloaded yet.`);
  const localPath = sdk.ModelRegistry.getFilePath(meta.url);

  const requested = overrideBackend || cfg.backend || "cpu";
  const safeCheck = await checkAndResolveSafeBackend({ requested, modelId: meta.id });
  const chosenBackend = safeCheck.backend;
  if (safeCheck.reverted) {
    await updateLocalConfig({ backend: "cpu" });
  }

  if (llmInstance && loadedModelId === meta.id && loadedBackend === chosenBackend) {
    return llmInstance;
  }
  const loadKey = `${meta.id}|${chosenBackend}`;
  // Strict singleton in-flight lock prevents duplicate concurrent 58s+78s loads!
  if (inFlightLoadPromise && inFlightLoadKey === loadKey) {
    return inFlightLoadPromise;
  }
  if (inFlightLoadPromise) {
    try { await inFlightLoadPromise; } catch { /* wait for prior load to settle */ }
    if (llmInstance && loadedModelId === meta.id && loadedBackend === chosenBackend) {
      return llmInstance;
    }
  }
  if (llmInstance) await unloadOfflineModel();

  const doLoad = async () => {
  recordModelStatus({
    loadState: "loading",
    modelName: meta.name,
    modelFormat: meta.format,
    modelSizeMb: meta.sizeMb,
    backend: chosenBackend,
    contextMax: Number(cfg.contextLength) || 2048,
  });

  const t0 = Date.now();
  const isGpuProbe = chosenBackend === "gpu";
  try {
    if (isGpuProbe) await markGpuProbeStarted(meta.id);
    const inst = sdk.createLLM({ enableMemoryTracking: true });
    const sysPrompt = buildLocalSystemPrompt(cfg);
    await inst.loadModel(localPath, {
      backend: chosenBackend,
      systemPrompt: sysPrompt,
      maxContextTokens: Number(cfg.contextLength) || 2048,
      maxOutputTokens: Number(cfg.maxTokens) || 28,
      temperature: typeof cfg.temperature === "number" ? cfg.temperature : 0.4,
      topK: Number(cfg.topK) || 40,
      topP: typeof cfg.topP === "number" ? cfg.topP : 0.9,
      numThreads: Number(cfg.numThreads) || 4,
      exactStats: true,
    });

    // 1-token XNNPACK kernel warm-up (keep resident prefix cached — do NOT reset unless GPU probe!)
    const tWarm = Date.now();
    try {
      await inst.execute([{ type: "text", text: "hi" }], () => {}, { maxOutputTokens: 1 });
      if (isGpuProbe) {
        inst.resetConversation(undefined, sysPrompt);
        await markGpuProbeSucceeded();
      }
      console.log(`[litertManager] warmup_ms=${Date.now() - tWarm} backend=${chosenBackend}`);
    } catch (smokeErr) {
      if (isGpuProbe) {
        console.warn("[litertManager] GPU smoke failed, falling back to CPU:", smokeErr?.message);
        try { await inst.unload?.(); } catch { /* ignore */ }
        await markGpuProbeSucceeded();
        return loadSelectedModel(meta.id, "cpu");
      }
    }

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
    loadedSystemPrompt = sysPrompt;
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
    if (isGpuProbe) {
      await markGpuProbeSucceeded();
      console.warn("[litertManager] GPU load failed, falling back to CPU:", err?.message);
      return loadSelectedModel(meta.id, "cpu");
    }
    recordModelStatus({ loadState: "error" });
    throw err;
  }
  };

  inFlightLoadKey = loadKey;
  inFlightLoadPromise = doLoad();
  try {
    return await inFlightLoadPromise;
  } finally {
    if (inFlightLoadKey === loadKey) {
      inFlightLoadPromise = null;
      inFlightLoadKey = null;
    }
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

/**
 * Re-applies the compact plain-text voice system prompt if installed voice caps
 * or persona style changed since load (zero model reload cost).
 */
export const syncSystemPromptIfNeeded = () => {
  if (!llmInstance) return false;
  const nextPrompt = buildLocalSystemPrompt(getLocalConfigSync());
  if (nextPrompt === loadedSystemPrompt) return false;
  try {
    console.log("[litertManager] prompt_reset=true (voice caps or style changed)");
    llmInstance.resetConversation(undefined, nextPrompt);
    loadedSystemPrompt = nextPrompt;
    return true;
  } catch {
    return false;
  }
};

export const generateStreamingReply = async (userText, { onToken, sttMs = 0, intentMs = 0, maxTokensOverride = null, mode = "offline_only", plainVoiceMode = true } = {}) => {
  const prompt = String(userText || "").trim();
  if (!prompt) return { reply: "", emotion: "neutral", avatarAction: "none", action: null, stopReason: "empty" };

  const tPrep0 = Date.now();
  inFlightCancelRequested = false;
  const cfg = getLocalConfigSync();
  const rollingTokPerSec = getTelemetrySnapshot().avgTokPerSec || 0;
  const voiceMaxTokens = Number(maxTokensOverride) || getVoiceTokenBudget({
    prompt,
    voiceCaps: getRuntimeVoiceCaps(),
    rollingTokPerSec,
    modelId: loadedModelId || cfg.selectedModelId,
    userMaxTokens: cfg.maxTokens,
  });
  // Fast reuse path when the exact model/backend is already resident in RAM
  const llm = llmInstance && loadedModelId === cfg.selectedModelId && loadedBackend === (cfg.backend || "cpu")
    ? llmInstance
    : await loadSelectedModel();
  if (plainVoiceMode) syncSystemPromptIfNeeded();
  const trace = startGenerationTrace();
  const reqTs = Date.now();
  const prepMs = reqTs - tPrep0;
  let raw = "";
  let stopReason = "eos";

  let lastTokenUiEmit = 0;
  let pendingUiBuf = "";
  try {
    raw = await llm.execute(
      [{ type: "text", text: prompt }],
      (tok, done) => {
        if (tok && !done) {
          trace.onToken(tok);
          if (onToken) {
            pendingUiBuf += tok;
            const now = Date.now();
            if (now - lastTokenUiEmit >= 110) {
              lastTokenUiEmit = now;
              onToken(pendingUiBuf);
              pendingUiBuf = "";
            }
          }
        }
      },
      { maxOutputTokens: voiceMaxTokens }
    );
    if (onToken && pendingUiBuf) { onToken(pendingUiBuf); pendingUiBuf = ""; }
  } catch (err) {
    if (inFlightCancelRequested || /INFERENCE_CANCELLED/i.test(String(err?.message || ""))) {
      stopReason = "barge_in";
    } else {
      stopReason = "error";
      trace.finish({ stopReason, sttMs, intentMs, mode });
      throw err;
    }
  }
  const resolveTs = Date.now();
  const execMs = resolveTs - reqTs;

  const tStats = Date.now();
  let stats = null;
  let memory = null;
  let contextUsed = null;
  try { stats = llm.getStats?.() || null; } catch { /* ignore */ }
  // Only query memory/context in benchmark mode (keep hot voice path lean)
  if (mode === "benchmark") {
    try { memory = llm.getMemoryUsage?.() || null; } catch { /* ignore */ }
    try { contextUsed = llm.getContextTokenCount?.(); } catch { /* ignore */ }
  }
  const cleanupMs = Date.now() - tStats;
  const nativeTotalMs = Math.round(stats?.totalTime || execMs);
  const gapVsNativeMs = execMs - nativeTotalMs;
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    console.log(`[litertManager:micro] prep_ms=${prepMs} exec_ms=${execMs} native_ms=${nativeTotalMs} gap_ms=${gapVsNativeMs} cleanup_ms=${cleanupMs}`);
  }
  if (stats?.tokensPerSecond > 0 && stats.tokensPerSecond < 4.0) {
    console.warn(`[offline:perf] throttle_suspected=true tok_s=${Number(stats.tokensPerSecond).toFixed(1)} backend=${loadedBackend}`);
  }
  if (stopReason === "eos" && stats?.completionTokens >= voiceMaxTokens) {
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

  if (plainVoiceMode) {
    let cleanReply = sanitizeVoiceStreamText(raw, { isFinal: true }).text;
    if (stopReason === "max_tokens") {
      cleanReply = trimToCompleteSentence(cleanReply);
    }
    return {
      reply: cleanReply,
      emotion: inferMoodFromText(cleanReply),
      avatarAction: "none",
      action: null,
      rawText: String(raw || ""),
      modelId: loadedModelId || cfg.selectedModelId,
      backend: loadedBackend,
      reqTs,
      resolveTs,
      telemetry: turn,
      stopReason,
    };
  }

  const parsed = parseLocalLlmOutput(raw);
  return { ...parsed, rawText: String(raw || ""), modelId: loadedModelId || cfg.selectedModelId, backend: loadedBackend, reqTs, resolveTs, telemetry: turn, stopReason };
};

export const runLocalSpeedBenchmark = async (onToken) => {
  const prompt = "Say hello in one short friendly Hinglish sentence.";
  const res = await generateStreamingReply(prompt, { onToken, mode: "benchmark" });
  const tps = res?.telemetry?.tokPerSec || 0;
  const rating = tps >= 18 ? "Excellent" : tps >= 10 ? "Smooth" : tps >= 5 ? "Usable" : "Slow";
  return { ...res, rating };
};

/**
 * One-tap user-triggered CPU vs GPU (OpenCL) benchmark for the active model.
 * Uses gpu_probe_in_progress crash-guard and saves the winner keyed by modelId.
 */
export const benchmarkCpuVsGpu = async (onProgress) => {
  const cfg = getLocalConfigSync();
  const modelId = cfg.selectedModelId || "lfm2.5-1.2b-instruct";
  const prompt = "Say hello in five words.";
  const results = {};

  for (const b of ["cpu", "gpu"]) {
    onProgress?.(`Benchmarking ${b.toUpperCase()}…`);
    const tLoad = Date.now();
    try {
      await unloadOfflineModel();
      const inst = await loadSelectedModel(modelId, b);
      const loadMs = Date.now() - tLoad;
      if (loadedBackend !== b) {
        results[b] = { ok: false, fallback: loadedBackend, loadMs, ttftMs: 0, tokPerSec: 0, memMb: 0 };
        continue;
      }
      const res = await generateStreamingReply(prompt, { mode: "benchmark", maxTokensOverride: 20 });
      const mem = (() => { try { return inst.getMemoryUsage?.(); } catch { return null; } })();
      results[b] = {
        ok: true,
        loadMs,
        ttftMs: Number(res?.telemetry?.ttftMs) || 0,
        tokPerSec: Number(res?.telemetry?.tokPerSec) || 0,
        memMb: mem?.availableMemoryBytes ? Math.round(mem.availableMemoryBytes / 1048576) : 0,
      };
    } catch (err) {
      results[b] = { ok: false, error: err?.message || "failed", loadMs: Date.now() - tLoad, ttftMs: 0, tokPerSec: 0, memMb: 0 };
    }
  }

  const cpuTps = results.cpu?.tokPerSec || 0;
  const gpuTps = results.gpu?.ok ? (results.gpu?.tokPerSec || 0) : 0;
  const winner = gpuTps > cpuTps * 1.1 ? "gpu" : "cpu";
  const saved = await saveBackendBenchmark(modelId, { winner, cpu: results.cpu, gpu: results.gpu });
  return saved;
};
