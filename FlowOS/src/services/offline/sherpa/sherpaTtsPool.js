/**
 * Single dual-slot LRU warm Piper VITS pool backed by createStreamingTTS().
 * Owns direct native AudioTrack PCM playback, Post-LLM Clause-1 fast-start pipelining
 * (zero LLM overlap, seamless single AudioTrack stream), and lazy Tier 0 phrase cache.
 */
import { getInstalledModelPath } from "./localVoiceModelManager";

const MAX_WARM_TTS_ENGINES = 2; // ~150-220 MB RAM total on 6 GB Realme 12x
const TTS_THREADS = 2;
const MAX_TIER0_CACHE = 10;
const MAX_TIER0_DURATION_MS = 3200;
export const PCM_FIRST_CHUNK = 1536; // ~69ms @ 22.05 kHz (ultra-fast first audio start)
export const PCM_WRITE_CHUNK = 3072; // ~139ms @ 22.05 kHz (smooth AudioTrack + fast barge-in)

const pool = new Map(); // modelId -> { engine, lastUsed, isStreaming }
const inFlight = new Map();
const tier0PcmCache = new Map();

export const splitPcmIntoChunks = (samples = [], chunkSize = PCM_WRITE_CHUNK, firstChunkSize = chunkSize) => {
  const len = samples?.length || 0;
  if (!len) return [];
  const first = Math.max(256, Number(firstChunkSize) || PCM_WRITE_CHUNK);
  const step = Math.max(256, Number(chunkSize) || PCM_WRITE_CHUNK);
  const out = [];
  let i = 0;
  while (i < len) {
    const size = i === 0 ? first : step;
    const end = Math.min(len, i + size);
    out.push(Array.isArray(samples) ? samples.slice(i, end) : Array.from(samples.subarray(i, end)));
    i = end;
  }
  return out;
};

/**
 * Splits a single-language reply > 7 words (> ~40 chars) into Clause 1 (4-6 words or
 * natural punctuation boundary) + remainder so AudioTrack starts ~1.0-1.3s earlier
 * while Clause 2 synthesizes in parallel. Short replies stay 1 single clip.
 */
export const splitClauseOneFastStart = (text = "") => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ").filter(Boolean);
  if (words.length <= 7 && clean.length <= 42) return [clean];

  // Prefer natural punctuation boundary inside first 2..7 words
  const headSearch = words.slice(0, Math.min(8, words.length)).join(" ");
  const pm = headSearch.match(/^(.{12,}?[.।?!,;:])\s+(.+)$/);
  if (pm) {
    const head = pm[1].trim();
    const rest = clean.slice(clean.indexOf(head) + head.length).trim();
    if (head && rest && rest.length >= 4) return [head, rest];
  }

  // Fallback: split cleanly after word 5 (keeps 4-6 word fast Clause 1)
  const splitAt = Math.min(5, Math.max(3, words.length - 3));
  const head = words.slice(0, splitAt).join(" ");
  const rest = words.slice(splitAt).join(" ");
  return rest.length >= 4 ? [head, rest] : [clean];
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

export const normalizeTier0Key = (modelId, speed, text) => {
  const norm = String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.।!?,;:'"]+$/g, "")
    .trim();
  return `${modelId}|${speed}|${norm}`;
};

const synthOrCache = async (engine, modelId, clause, speed, computeEnvelope) => {
  const cacheKey = normalizeTier0Key(modelId, speed, clause);
  const cached = tier0PcmCache.get(cacheKey);
  if (cached) return { ...cached, genMs: 0, envMs: 0, tier0Hit: true };

  const tGen = Date.now();
  const raw = await synthesizeStreamSamples(engine, clause, speed);
  const genMs = Date.now() - tGen;
  if (!raw.samples.length) return { samples: [], sampleRate: 22050, durationMs: 0, envelope: [], genMs, envMs: 0, tier0Hit: false };

  const tEnv = Date.now();
  const durationMs = Math.round((raw.samples.length / raw.sampleRate) * 1000);
  const envelope = computeEnvelope ? computeEnvelope(raw.samples, raw.sampleRate) : [];
  const envMs = Date.now() - tEnv;
  const entry = { samples: raw.samples, sampleRate: raw.sampleRate, durationMs, envelope };
  cacheTier0Entry(cacheKey, entry);
  return { ...entry, genMs, envMs, tier0Hit: false };
};

export const computeClauseDeadlineMs = (totalDurMs, clause2WaitMs = 0, clauseCount = 1) =>
  Math.max(1000, (Number(totalDurMs) || 0) + (clauseCount > 1 ? (Number(clause2WaitMs) || 0) + 420 : 280));

export const playPooledAudioTrack = async (
  sdk,
  text,
  modelId,
  computeEnvelope,
  { speed = 1.0, isAborted = null, onPrepared = null, onExtendLipSync = null, onFirstAudio = null } = {}
) => {
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, reason: "empty_text", ttsMode: "audiotrack" };
  const t0 = Date.now();
  const safeSpeed = Number(Math.max(0.6, Math.min(1.6, Number(speed) || 1.0)).toFixed(2));
  const clauses = splitClauseOneFastStart(clean);

  try {
    const { engine, cacheHit, initMs } = await acquireTtsEngine(sdk, modelId);
    if (!engine?.startPcmPlayer || !engine?.writePcmChunk || !engine?.generateSpeechStream) {
      return { ok: false, reason: "audiotrack_unavailable", ttsMode: "audiotrack" };
    }
    if (isAborted?.()) return { ok: false, aborted: true, ttsMode: "audiotrack", cacheHit, tier0Hit: false };

    // 1. Synthesize Clause 1 first (~450-600ms) for instant AudioTrack start
    const c1 = await synthOrCache(engine, modelId, clauses[0], safeSpeed, computeEnvelope);
    if (!c1.samples.length) return { ok: false, reason: "empty_samples", ttsMode: "audiotrack", cacheHit, tier0Hit: false };
    if (isAborted?.()) return { ok: false, aborted: true, ttsMode: "audiotrack", cacheHit, tier0Hit: c1.tier0Hit };

    let totalGenMs = c1.genMs;
    let totalEnvMs = c1.envMs;
    let totalDurMs = c1.durationMs;
    let tier0Hit = c1.tier0Hit;

    // 2. Open AudioTrack immediately (defer WebView JS prep until right after chunk 0 starts!)
    const tOpen = Date.now();
    await engine.startPcmPlayer(c1.sampleRate, 1);
    const openMs = Date.now() - tOpen;

    // 3. Kick off Clause 2 synth IN PARALLEL while Clause 1 plays into the SAME AudioTrack
    const restPromise = clauses.length > 1
      ? synthOrCache(engine, modelId, clauses.slice(1).join(" "), safeSpeed, computeEnvelope).catch(() => null)
      : null;

    const playStart = Date.now();
    let notified = false;
    let aborted = false;
    let clause2WaitMs = 0;

    const writeAll = async (samples, useSmallFirst) => {
      const chunks = splitPcmIntoChunks(samples, PCM_WRITE_CHUNK, useSmallFirst ? PCM_FIRST_CHUNK : PCM_WRITE_CHUNK);
      for (let i = 0; i < chunks.length; i += 1) {
        if (isAborted?.()) { aborted = true; return; }
        // Extend wall-clock cap by c2_wait_ms + drain safety on clauses=2 so final words never clip
        if (Date.now() - playStart > computeClauseDeadlineMs(totalDurMs, clause2WaitMs, clauses.length)) return;
        if (!notified) {
          notified = true;
          // Emit prepare BEFORE start so AvatarWebView receives timeline + energyEnv and fires [lipSync]!
          onPrepared?.({ durationMs: c1.durationMs, envelope: c1.envelope });
          onFirstAudio?.("sherpa");
        }
        await engine.writePcmChunk(chunks[i]);
      }
    };

    await writeAll(c1.samples, true);

    if (restPromise && !aborted) {
      const tWait2 = Date.now();
      const c2 = await restPromise;
      clause2WaitMs = Date.now() - tWait2;
      if (c2?.samples?.length && !isAborted?.()) {
        const c1DurMs = totalDurMs;
        totalGenMs += c2.genMs;
        totalEnvMs += c2.envMs;
        totalDurMs += c2.durationMs;
        if (c2.tier0Hit) tier0Hit = true;
        onExtendLipSync?.({
          offsetMs: c1DurMs,
          totalDurationMs: totalDurMs,
          clause2DurationMs: c2.durationMs,
          appendEnvelope: c2.envelope,
          appendText: clauses.slice(1).join(" "),
        });
        await writeAll(c2.samples, false);
      }
    }

    const tTail = Date.now();
    try { await engine.stopPcmPlayer(); } catch { /* safe ignore */ }
    const tailMs = Date.now() - tTail;

    const playMs = Date.now() - playStart;
    const endDriftMs = Math.round(playMs - totalDurMs);
    console.log(`[sherpa:tts] mode=audiotrack clauses=${clauses.length} model=${modelId} tts_cache=${cacheHit ? "hit" : "miss"} tier0=${tier0Hit ? "hit" : "miss"} init_ms=${initMs} open_ms=${openMs} c2_wait_ms=${clause2WaitMs} tail_ms=${tailMs} chars=${clean.length} dur_ms=${totalDurMs} gen_ms=${totalGenMs} env_ms=${totalEnvMs} play_ms=${playMs} end_drift_ms=${endDriftMs} total_ms=${Date.now() - t0}`);
    return { ok: !aborted, aborted, ttsMode: "audiotrack", cacheHit, tier0Hit, initMs, genMs: totalGenMs, envMs: totalEnvMs, openMs, tailMs, durationMs: totalDurMs, playMs, endDriftMs };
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
