/**
 * Warm singleton streaming (online) STT wrapper over react-native-sherpa-onnx OnlineRecognizer.
 * Decoupled from sherpaVoiceEngine.js (mutual unload is coordinated in offlineSttAdapter.js).
 * Batches PCM live-stream chunks to ~100-200ms (1600-3200 floats) to avoid RN bridge churn.
 */
import { enableSessionMicRouting, disableSessionMicRouting } from "../../audio/audioService";
import { dedupeWhisperTranscript } from "../voice/pcmVadHelper";
import { getInstalledModelPath } from "./localVoiceModelManager";
import { isSherpaNativeAvailable } from "./sherpaAvailability";

const PCM_SAMPLE_RATE = 16000;
const BATCH_MIN_SAMPLES = 1600; // ~100ms
const BATCH_MAX_SAMPLES = 3200; // ~200ms
const PARTIAL_THROTTLE_MS = 110; // ~9 Hz live caption updates
const MAX_STREAM_MS = 12000;

let cachedSttSdk = undefined;
let cachedAudioSdk = undefined;
let activeEngine = null;
let activeModelId = null;

let activeStopper = null; // barge-in (immediate cancel, no finalize)
let activeFinisher = null; // manual tap-to-stop (stamp speechEndMs + drain finalize)

const getSttSdk = () => {
  if (!isSherpaNativeAvailable()) return null;
  if (cachedSttSdk !== undefined) return cachedSttSdk;
  try { cachedSttSdk = require("react-native-sherpa-onnx/stt"); } catch { cachedSttSdk = null; }
  return cachedSttSdk;
};

const getAudioSdk = () => {
  if (!isSherpaNativeAvailable()) return null;
  if (cachedAudioSdk !== undefined) return cachedAudioSdk;
  try { cachedAudioSdk = require("react-native-sherpa-onnx/audio"); } catch { cachedAudioSdk = null; }
  return cachedAudioSdk;
};

export const isStreamingSttLoaded = () => Boolean(activeEngine);

export const warmStreamingSttEngine = async (modelId = "streaming-zipformer-en-20m", modelType = "transducer") => {
  try {
    if (!isSherpaNativeAvailable() || !modelId) return false;
    const { initMs, cacheHit } = await ensureStreamingEngine(modelId, modelType);
    if (!cacheHit) console.log(`[sherpa:stream] warmed model=${modelId} init_ms=${initMs}`);
    return true;
  } catch (err) {
    console.warn("[sherpa:stream] warm skipped:", err?.message || err);
    return false;
  }
};

export const unloadStreamingStt = async () => {
  if (!activeEngine) return;
  const eng = activeEngine;
  activeEngine = null;
  activeModelId = null;
  try { await eng.destroy(); } catch { /* safe ignore */ }
};

export const stopActiveStreamingStt = async () => {
  activeFinisher = null;
  const fn = activeStopper;
  activeStopper = null;
  if (fn) {
    try { await fn(); } catch { /* safe ignore */ }
  }
};

export const finishActiveStreamingStt = () => {
  const fn = activeFinisher;
  if (!fn) return false;
  try { fn(); return true; } catch { return false; }
};

const ensureStreamingEngine = async (modelId, modelType = "transducer") => {
  const sdk = getSttSdk();
  if (!sdk?.createStreamingSTT) {
    throw new Error("sherpa-onnx streaming STT not compiled in this APK");
  }
  if (activeEngine && activeModelId === modelId) {
    return { engine: activeEngine, cacheHit: true, initMs: 0 };
  }
  const modelDir = await getInstalledModelPath(modelId);
  if (!modelDir) throw new Error(`Streaming STT model ${modelId} not downloaded`);

  await unloadStreamingStt();
  const t0 = Date.now();
  const engine = await sdk.createStreamingSTT({
    modelPath: { type: "file", path: modelDir },
    modelType,
    provider: "cpu",
    numThreads: 2, // Dimensity 6100 (2xA76) sweet spot
    decodingMethod: "greedy_search",
    enableEndpoint: true,
    enableInputNormalization: true,
    endpointConfig: {
      rule1: { mustContainNonSilence: false, minTrailingSilence: 2.4, minUtteranceLength: 0 },
      rule2: { mustContainNonSilence: true, minTrailingSilence: 1.0, minUtteranceLength: 0 },
      rule3: { mustContainNonSilence: false, minTrailingSilence: 0, minUtteranceLength: 12.0 },
    },
  });
  const initMs = Date.now() - t0;
  activeEngine = engine;
  activeModelId = modelId;
  return { engine, cacheHit: false, initMs };
};

const concatFloatChunks = (list) => {
  let len = 0;
  for (const c of list) len += c.length;
  const out = new Array(len);
  let pos = 0;
  for (const c of list) {
    for (let i = 0; i < c.length; i += 1) out[pos++] = c[i];
  }
  return out;
};

/**
 * Captures live 16 kHz mono PCM from mic, feeds batched 100-200ms chunks into
 * sherpa-onnx OnlineRecognizer, emits throttled onPartial(text), and resolves
 * using the unified offline STT contract.
 */
export const captureAndStreamEn = async ({
  modelId = "streaming-zipformer-en-20m",
  modelType = "transducer",
  maxMs = MAX_STREAM_MS,
  onPartial = null,
} = {}) => {
  const audioSdk = getAudioSdk();
  if (!audioSdk?.createPcmLiveStream) {
    return {
      ok: false, text: "", sttSrc: "sherpa_stream_en", sttMs: 0,
      recordMs: 0, speechEndMs: Date.now(), trimPct: 0, deduped: false,
      endpoint: false, reason: "pcm_stream_unavailable",
    };
  }

  let engine;
  let cacheHit = true;
  let initMs = 0;
  let stream;
  try {
    const loaded = await ensureStreamingEngine(modelId, modelType);
    engine = loaded.engine;
    cacheHit = loaded.cacheHit;
    initMs = loaded.initMs;
    stream = await engine.createStream();
  } catch (err) {
    console.warn(`[sherpa:stream] init error model=${modelId} msg=${err?.message || err}`);
    return {
      ok: false, text: "", sttSrc: "sherpa_stream_en", sttMs: 0,
      recordMs: 0, speechEndMs: Date.now(), trimPct: 0, deduped: false,
      endpoint: false, reason: err?.message || "stream_init_failed",
    };
  }

  const tCaptureStart = Date.now();
  try { await enableSessionMicRouting(); } catch { /* fallback to phone mic */ }
  const pcmStream = audioSdk.createPcmLiveStream({ sampleRate: PCM_SAMPLE_RATE, channelCount: 1 });

  let pendingChunks = [];
  let pendingSamples = 0;
  let processing = Promise.resolve();
  let latestText = "";
  let lastPartialEmit = 0;
  let finished = false;
  let aborted = false;
  let endpointHit = false;
  let manualCut = false;
  let errorMsg = "";
  let speechStartMs = 0;
  let speechEndMs = 0;

  const emitPartial = (txt) => {
    if (!onPartial || !txt) return;
    const now = Date.now();
    if (now - lastPartialEmit >= PARTIAL_THROTTLE_MS) {
      lastPartialEmit = now;
      try { onPartial(txt); } catch { /* ignore */ }
    }
  };

  const flushBatch = (force = false) => {
    if (finished || aborted || !pendingSamples) return;
    if (!force && pendingSamples < BATCH_MIN_SAMPLES) return;
    const batch = concatFloatChunks(pendingChunks);
    pendingChunks = [];
    pendingSamples = 0;

    // Serialize native decode calls per OnlineStream
    processing = processing.then(async () => {
      if (finished || aborted || !stream) return;
      try {
        const res = await stream.processAudioChunk(batch, PCM_SAMPLE_RATE);
        const txt = String(res?.result?.text || "").trim();
        if (txt) {
          if (!speechStartMs) speechStartMs = Date.now();
          latestText = txt;
          emitPartial(txt);
        }
        if (res?.isEndpoint && txt.length >= 2) {
          endpointHit = true;
          speechEndMs = Date.now();
          endCapture(false);
        }
      } catch (err) {
        if (!finished && !aborted) {
          errorMsg = err?.message || "stream_decode_error";
          endCapture(false);
        }
      }
    });
  };

  let resolveDone;
  let unsubData = null;
  let unsubErr = null;
  let maxTimer = null;

  const endCapture = (isAbort = false) => {
    if (finished) return;
    finished = true;
    aborted = isAbort;
    if (!speechEndMs) speechEndMs = Date.now();
    activeStopper = null;
    activeFinisher = null;
    if (maxTimer) clearTimeout(maxTimer);
    try { unsubData?.(); } catch { /* ignore */ }
    try { unsubErr?.(); } catch { /* ignore */ }
    resolveDone?.();
  };

  const donePromise = new Promise((res) => { resolveDone = res; });

  activeStopper = () => endCapture(true);
  activeFinisher = () => {
    manualCut = true;
    speechEndMs = Date.now();
    endCapture(false);
  };

  unsubData = pcmStream.onData((samples) => {
    if (finished || aborted || !samples?.length) return;
    pendingChunks.push(samples);
    pendingSamples += samples.length;
    if (pendingSamples >= BATCH_MAX_SAMPLES || pendingSamples >= BATCH_MIN_SAMPLES) {
      flushBatch(false);
    }
  });

  unsubErr = pcmStream.onError((msg) => {
    errorMsg = String(msg || "pcm_stream_error");
    endCapture(false);
  });

  maxTimer = setTimeout(() => endCapture(false), Math.max(3000, maxMs));

  try {
    await pcmStream.start();
    await donePromise;
  } catch (err) {
    errorMsg = errorMsg || err?.message || "pcm_start_failed";
  }

  const recordMs = (speechEndMs || Date.now()) - tCaptureStart;
  let finalizeMs = 0;

  try { await pcmStream.stop(); } catch { /* safe ignore */ }
  try {
    if (!aborted && !errorMsg && stream) {
      const tFin = Date.now();
      await processing;
      // Drain remaining buffered samples on manual cut / timeout
      if (pendingSamples > 0) {
        const tail = concatFloatChunks(pendingChunks);
        pendingChunks = [];
        pendingSamples = 0;
        const r = await stream.processAudioChunk(tail, PCM_SAMPLE_RATE);
        const t = String(r?.result?.text || "").trim();
        if (t) latestText = t;
      }
      await stream.inputFinished();
      while (await stream.isReady()) {
        await stream.decode();
      }
      const fin = await stream.getResult();
      const finTxt = String(fin?.text || "").trim();
      if (finTxt) latestText = finTxt;
      finalizeMs = Date.now() - tFin;
    }
  } catch (err) {
    if (!errorMsg) errorMsg = err?.message || "stream_finalize_error";
  } finally {
    try { await stream?.reset?.(); } catch { /* ignore */ }
    try { await stream?.release?.(); } catch { /* ignore */ }
    try { await disableSessionMicRouting(); } catch { /* ignore */ }
  }

  if (aborted) {
    return {
      ok: false, aborted: true, text: "", sttSrc: "sherpa_stream_en",
      sttMs: finalizeMs, recordMs, speechEndMs, trimPct: 0, deduped: false,
      endpoint: false, reason: "aborted",
    };
  }

  if (errorMsg) {
    console.warn(`[sherpa:stream] error model=${modelId} msg=${errorMsg}`);
    return {
      ok: false, text: "", sttSrc: "sherpa_stream_en",
      sttMs: finalizeMs, recordMs, speechEndMs, trimPct: 0, deduped: false,
      endpoint: false, reason: errorMsg,
    };
  }

  const { text, deduped } = dedupeWhisperTranscript(latestText, 200);
  const alphaLen = text.replace(/[^a-zA-Z0-9]/g, "").length;
  const endTag = endpointHit ? "true" : (manualCut ? "manual" : "cap");
  console.log(`[sherpa:stream] model=${modelId} init_ms=${initMs} cache=${cacheHit ? "hit" : "miss"} record_ms=${recordMs} finalize_ms=${finalizeMs} endpoint=${endTag} chars=${text.length}`);

  if (alphaLen < 2) {
    return {
      ok: false, text: "", sttSrc: "sherpa_stream_en",
      sttMs: finalizeMs, recordMs, speechEndMs, trimPct: 0, deduped,
      endpoint: endpointHit, reason: "no_speech",
    };
  }

  return {
    ok: true, text, sttSrc: "sherpa_stream_en",
    sttMs: finalizeMs, recordMs, speechStartMs: speechStartMs || tCaptureStart, speechEndMs, trimPct: 0, deduped,
    endpoint: endpointHit || manualCut, reason: "",
  };
};
