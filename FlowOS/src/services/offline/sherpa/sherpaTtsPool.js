/**
 * Single dual-slot LRU warm Piper VITS pool backed by createStreamingTTS().
 * Owns direct native AudioTrack PCM playback + lazy Tier 0 phrase cache
 * with ZERO duplicate models in 6 GB RAM.
 */
import { getInstalledModelPath } from "./localVoiceModelManager";

const MAX_WARM_TTS_ENGINES = 2; // ~150-220 MB RAM total on 6 GB Realme 12x
const TTS_THREADS = 2;
const MAX_TIER0_CACHE = 10;
const MAX_TIER0_DURATION_MS = 3200;
export const PCM_WRITE_CHUNK = 3072; // ~139ms @ 22.05 kHz (smooth AudioTrack + fast barge-in)

const pool = new Map(); // modelId -> { engine, lastUsed, isStreaming }
const inFlight = new Map();
const tier0PcmCache = new Map(); // `${modelId}|${speed}|${normText}` -> { samples, sampleRate, durationMs, envelope }

export const splitPcmIntoChunks = (samples = [], chunkSize = PCM_WRITE_CHUNK) => {
  const len = samples?.length || 0;
  if (!len) return [];
  const step = Math.max(256, Number(chunkSize) || PCM_WRITE_CHUNK);
  const out = [];
  for (let i = 0; i < len; i += step) {
    const end = Math.min(len, i + step);
    out.push(Array.isArray(samples) ? samples.slice(i, end) : Array.from(samples.subarray(i, end)));
  }
  return out;
};

const cacheTier0Entry = (key, entry) => {
  if (!key || !entry || entry.durationMs > MAX_TIER0_DURATION_MS) return;
  if (tier0PcmCache.has(key)) tier0PcmCache.delete(key);
  while (tier0PcmCache.size >= MAX_TIER0_CACHE) {
    const oldest = tier0PcmCache.keys().next().value;
    if (oldest === undefined) break;
    tier0PcmCache.delete(oldest);
  }
  tier0PcmCache.set(key, entry);
};

export const synthesizeStreamSamples = (engine, text, speed) =>
  new Promise((resolve, reject) => {
    const collected = [];
    let sampleRate = 22050;
    let settled = false;
    const finish = (fn, val) => { if (settled) return; settled = true; fn(val); };

    engine.generateSpeechStream(
      text,
      { speed: Math.max(0.6, Math.min(1.6, Number(speed) || 1.0)) },
      {
        onChunk: (ev) => {
          if (ev?.sampleRate) sampleRate = Number(ev.sampleRate) || 22050;
          const arr = ev?.samples;
          if (arr && arr.length) {
            for (let i = 0; i < arr.length; i += 1) collected.push(arr[i]);
          }
        },
        onEnd: () => finish(resolve, { samples: collected, sampleRate }),
        onError: (err) => finish(reject, new Error(err?.message || "tts_stream_error")),
      }
    ).catch((err) => finish(reject, err));
  });

const evictIfNeeded = async (incomingId) => {
  if (pool.has(incomingId) || pool.size < MAX_WARM_TTS_ENGINES) return;
  let oldestKey = null;
  let oldestTs = Infinity;
  for (const [k, entry] of pool.entries()) {
    if (entry.lastUsed < oldestTs) { oldestTs = entry.lastUsed; oldestKey = k; }
  }
  if (!oldestKey) return;
  const evicted = pool.get(oldestKey);
  pool.delete(oldestKey);
  try { await evicted?.engine?.stopPcmPlayer?.(); } catch { /* ignore */ }
  try { await evicted?.engine?.destroy?.(); } catch { /* ignore */ }
  console.log(`[sherpa:tts] evicted lru_model=${oldestKey}`);
};

export const acquireTtsEngine = async (sdk, modelId) => {
  const factory = sdk?.createStreamingTTS || sdk?.createTTS;
  if (!factory) throw new Error("sherpa-onnx TTS not compiled in this APK");
  if (!modelId) throw new Error("Missing TTS modelId");

  const existing = pool.get(modelId);
  if (existing?.engine) {
    existing.lastUsed = Date.now();
    return { engine: existing.engine, cacheHit: true, initMs: 0, isStreaming: existing.isStreaming };
  }
  if (inFlight.has(modelId)) {
    const res = await inFlight.get(modelId);
    return { ...res, cacheHit: true };
  }

  const isStreaming = Boolean(sdk?.createStreamingTTS);
  const loadPromise = (async () => {
    const t0 = Date.now();
    const modelDir = await getInstalledModelPath(modelId);
    if (!modelDir) throw new Error(`Voice model ${modelId} not downloaded`);
    await evictIfNeeded(modelId);
    const engine = await factory({
      modelPath: { type: "file", path: modelDir },
      modelType: "vits",
      provider: "cpu",
      numThreads: TTS_THREADS,
    });
    const initMs = Date.now() - t0;
    pool.set(modelId, { engine, lastUsed: Date.now(), isStreaming });
    console.log(`[sherpa:tts] pool_load model=${modelId} streaming=${isStreaming} init_ms=${initMs} slots=${pool.size}/${MAX_WARM_TTS_ENGINES}`);
    return { engine, cacheHit: false, initMs, isStreaming };
  })();

  inFlight.set(modelId, loadPromise);
  try { return await loadPromise; } finally { inFlight.delete(modelId); }
};

export const playPooledAudioTrack = async (
  sdk,
  text,
  modelId,
  computeEnvelope,
  { speed = 1.0, isAborted = null, onPrepared = null, onFirstAudio = null } = {}
) => {
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, reason: "empty_text", ttsMode: "audiotrack" };
  const t0 = Date.now();
  const safeSpeed = Number(Math.max(0.6, Math.min(1.6, Number(speed) || 1.0)).toFixed(2));
  const cacheKey = `${modelId}|${safeSpeed}|${clean.toLowerCase()}`;

  try {
    const { engine, cacheHit, initMs } = await acquireTtsEngine(sdk, modelId);
    if (!engine?.startPcmPlayer || !engine?.writePcmChunk || !engine?.generateSpeechStream) {
      return { ok: false, reason: "audiotrack_unavailable", ttsMode: "audiotrack" };
    }
    if (isAborted?.()) return { ok: false, aborted: true, ttsMode: "audiotrack", cacheHit, tier0Hit: false };

    let samples; let sampleRate; let durationMs; let envelope;
    let genMs = 0; let envMs = 0; let tier0Hit = false;
    const cached = tier0PcmCache.get(cacheKey);
    if (cached) {
      tier0Hit = true;
      ({ samples, sampleRate, durationMs, envelope } = cached);
    } else {
      const tGen = Date.now();
      const raw = await synthesizeStreamSamples(engine, clean, safeSpeed);
      genMs = Date.now() - tGen;
      ({ samples, sampleRate } = raw);
      if (!samples.length) return { ok: false, reason: "empty_samples", ttsMode: "audiotrack", cacheHit, tier0Hit: false };
      const tEnv = Date.now();
      durationMs = Math.round((samples.length / sampleRate) * 1000);
      envelope = computeEnvelope ? computeEnvelope(samples, sampleRate) : [];
      envMs = Date.now() - tEnv;
      cacheTier0Entry(cacheKey, { samples, sampleRate, durationMs, envelope });
    }

    if (isAborted?.()) return { ok: false, aborted: true, ttsMode: "audiotrack", cacheHit, tier0Hit, genMs, envMs };
    onPrepared?.({ durationMs, envelope });

    const chunks = splitPcmIntoChunks(samples, PCM_WRITE_CHUNK);
    await engine.startPcmPlayer(sampleRate, 1);
    const playStart = Date.now();
    let notified = false;
    let aborted = false;
    for (let i = 0; i < chunks.length; i += 1) {
      if (isAborted?.()) { aborted = true; break; }
      if (!notified) { notified = true; onFirstAudio?.("sherpa"); }
      await engine.writePcmChunk(chunks[i]);
    }
    if (!aborted) await new Promise((r) => setTimeout(r, 70));
    try { await engine.stopPcmPlayer(); } catch { /* safe ignore */ }

    const playMs = Date.now() - playStart;
    const endDriftMs = Math.round(playMs - durationMs);
    console.log(`[sherpa:tts] mode=audiotrack model=${modelId} tts_cache=${cacheHit ? "hit" : "miss"} tier0=${tier0Hit ? "hit" : "miss"} init_ms=${initMs} chars=${clean.length} dur_ms=${durationMs} gen_ms=${genMs} env_ms=${envMs} play_ms=${playMs} end_drift_ms=${endDriftMs} total_ms=${Date.now() - t0}`);
    return { ok: !aborted, aborted, ttsMode: "audiotrack", cacheHit, tier0Hit, initMs, genMs, envMs, durationMs, playMs, endDriftMs };
  } catch (err) {
    try { await stopAllPcmPlayers(); } catch { /* ignore */ }
    return { ok: false, reason: err?.message || "audiotrack_error", ttsMode: "audiotrack" };
  }
};

export const stopAllPcmPlayers = async () => {
  await Promise.all(
    Array.from(pool.values()).map(async (e) => {
      try { await e?.engine?.cancelSpeechStream?.(); } catch { /* ignore */ }
      try { await e?.engine?.stopPcmPlayer?.(); } catch { /* ignore */ }
    })
  );
};

export const destroyAllTtsEngines = async () => {
  const entries = Array.from(pool.values());
  pool.clear();
  await Promise.all(
    entries.map(async (e) => {
      try { await e?.engine?.stopPcmPlayer?.(); } catch { /* ignore */ }
      try { await e?.engine?.destroy?.(); } catch { /* ignore */ }
    })
  );
};

export const getWarmTtsModelIds = () => Array.from(pool.keys());
