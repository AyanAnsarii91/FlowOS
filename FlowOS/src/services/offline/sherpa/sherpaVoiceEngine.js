import * as LegacyFS from "expo-file-system/legacy";
import { enableSessionMicRouting, disableSessionMicRouting } from "../../audio/audioService";
import { getInstalledModelPath } from "./localVoiceModelManager";
import { isSherpaNativeAvailable } from "./sherpaAvailability";
import {
  acquireTtsEngine,
  destroyAllTtsEngines,
  playPooledAudioTrack,
  prewarmTier0Phrase,
  splitPcmIntoChunks,
  stopAllPcmPlayers,
  synthesizeStreamSamples,
} from "./sherpaTtsPool";
import {
  chunkRmsDb,
  computeAdaptiveThresholds,
  dedupeWhisperTranscript,
  trimPcmAdaptive,
} from "../voice/pcmVadHelper";

const ENV_HZ = 35;
const PCM_SAMPLE_RATE = 16000;
const PCM_DEFAULT_FLOOR_DB = -52;
const PCM_ONSET_WAIT_MS = 4200;
const MIN_SPEECH_ONSET_SAMPLES = Math.round(PCM_SAMPLE_RATE * 0.14); // ~140ms sustained speech
const MIN_UTTERANCE_MS = 650; // Snappy endpoint once speech starts (cuts 2-3s trailing dead air)
const MIN_TRIMMED_SAMPLES = Math.round(PCM_SAMPLE_RATE * 0.55); // 0.55s min sent to Whisper
const MAX_PCM_SAMPLES = PCM_SAMPLE_RATE * 7; // ~7s PCM buffer cap

let cachedTtsSdk = undefined;
let cachedSttSdk = undefined;
let cachedAudioSdk = undefined;
let activeSttEngine = null;
let activeSttModelId = null;
let activeSttLang = null;

const getTtsSdk = () => {
  if (!isSherpaNativeAvailable()) return null;
  if (cachedTtsSdk !== undefined) return cachedTtsSdk;
  try { cachedTtsSdk = require("react-native-sherpa-onnx/tts"); } catch { cachedTtsSdk = null; }
  return cachedTtsSdk;
};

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

export const isSherpaAvailable = () => isSherpaNativeAvailable();

export const unloadNeuralTts = async () => {
  await destroyAllTtsEngines();
};

export const unloadNeuralStt = async () => {
  if (!activeSttEngine) return;
  const eng = activeSttEngine;
  activeSttEngine = null;
  activeSttModelId = null;
  activeSttLang = null;
  try { await eng.destroy(); } catch { /* safe ignore */ }
};

export const unloadAllSherpa = async () => {
  await Promise.all([unloadNeuralTts(), unloadNeuralStt()]);
};

/**
 * Computes a real ~35 Hz normalized PCM energy envelope (0..1) directly from
 * sherpa-onnx float samples [-1, 1] for crisp offline megumi.vrm lip-sync.
 */
export const computePcmEnergyEnvelope = (samples = [], sampleRate = 22050) => {
  if (!samples || !samples.length) return [];
  const sr = Math.max(8000, Number(sampleRate) || 22050);
  const hop = Math.max(1, Math.round(sr / ENV_HZ));
  const frames = Math.max(1, Math.floor(samples.length / hop));
  const env = new Array(frames);
  let peak = 0.001;
  for (let f = 0; f < frames; f += 1) {
    const start = f * hop;
    const end = Math.min(samples.length, start + hop);
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    env[f] = rms;
    if (rms > peak) peak = rms;
  }
  return env.map((v) => {
    const n = v / peak;
    return n < 0.08 ? 0 : Number(Math.min(1, Math.pow(n, 0.72)).toFixed(3));
  });
};

/**
 * Silently pre-warms up to 2 ONNX TTS voices sequentially (matches Kotlin's
 * single-thread ttsInitExecutor) so Turn 1 and HI <-> EN swaps stay 0ms reload.
 */
export const warmTtsEngine = async (modelId) => {
  try {
    const sdk = getTtsSdk();
    if (!isSherpaNativeAvailable() || !sdk?.createTTS || !modelId) return false;
    await acquireTtsEngine(sdk, modelId);
    return true;
  } catch {
    return false;
  }
};

export const warmTtsEngines = async (modelIds = [], tier0Phrases = [], speed = 1.0) => {
  const unique = Array.from(new Set(modelIds.filter(Boolean))).slice(0, 2);
  const sdk = getTtsSdk();
  for (const id of unique) {
    await warmTtsEngine(id);
  }
  // Pre-warm default single-clause greeting into Tier 0 PCM using actual configured speed!
  if (sdk && unique[0] && Array.isArray(tier0Phrases) && tier0Phrases.length) {
    for (const p of tier0Phrases.slice(0, 2)) {
      await prewarmTier0Phrase(sdk, unique[0], p, computePcmEnergyEnvelope, speed).catch(() => {});
    }
  }
};

export { splitPcmIntoChunks };

export const stopActiveAudioTrack = async () => {
  await stopAllPcmPlayers();
};

/**
 * Direct zero-WAV native AudioTrack TTS playback with lazy Tier 0 phrase caching.
 */
export const synthesizeAndPlayAudioTrack = async (text, modelId, opts = {}) =>
  playPooledAudioTrack(getTtsSdk(), text, modelId, computePcmEnergyEnvelope, opts);

/**
 * Legacy WAV fallback (used only if direct AudioTrack playback fails/unavailable).
 */
export const synthesizeNeuralToWav = async (text, modelId, { speed = 1.0, outName = "flowos-sherpa.wav" } = {}) => {
  const sdk = getTtsSdk();
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, reason: "empty_text" };
  const t0 = Date.now();
  try {
    const { engine, cacheHit, initMs, isStreaming } = await acquireTtsEngine(sdk, modelId);
    const tGen = Date.now();
    const audio = isStreaming
      ? await synthesizeStreamSamples(engine, clean, speed)
      : await engine.generateSpeech(clean, { speed: Math.max(0.6, Math.min(1.6, Number(speed) || 1.0)) });
    const genMs = Date.now() - tGen;
    const samples = audio?.samples || [];
    const sampleRate = Number(audio?.sampleRate) || 22050;
    if (!samples.length) return { ok: false, reason: "empty_samples", cacheHit, initMs };

    const tSave = Date.now();
    const wavPath = `${String(LegacyFS.cacheDirectory || "").replace(/^file:\/\//i, "")}${outName}`;
    await sdk.saveAudioToFile({ samples, sampleRate }, wavPath);
    const saveMs = Date.now() - tSave;
    const tEnv = Date.now();
    const durationMs = Math.round((samples.length / sampleRate) * 1000);
    const envelope = computePcmEnergyEnvelope(samples, sampleRate);
    const envMs = Date.now() - tEnv;
    const totalSynthMs = Date.now() - t0;
    console.log(`[sherpa:tts] mode=wav model=${modelId} tts_cache=${cacheHit ? "hit" : "miss"} init_ms=${initMs} chars=${clean.length} dur_ms=${durationMs} gen_ms=${genMs} save_ms=${saveMs} env_ms=${envMs} total_ms=${totalSynthMs}`);
    return {
      ok: true,
      wavUri: `file://${wavPath}`,
      durationMs,
      sampleRate,
      envelope,
      synthMs: totalSynthMs,
      cacheHit,
      initMs,
    };
  } catch (err) {
    return { ok: false, reason: err?.message || "sherpa_tts_error", synthMs: Date.now() - t0, cacheHit: false, initMs: 0 };
  }
};

const ensureSttEngine = async (modelId, language = "auto") => {
  const sdk = getSttSdk();
  if (!sdk?.createSTT) throw new Error("sherpa-onnx STT not compiled in this APK");
  const langCode = language === "hi" ? "hi" : language === "en" ? "en" : "";
  if (activeSttEngine && activeSttModelId === modelId && activeSttLang === langCode) {
    return { engine: activeSttEngine, cacheHit: true, initMs: 0 };
  }

  const modelDir = await getInstalledModelPath(modelId);
  if (!modelDir) throw new Error(`STT model ${modelId} not downloaded`);

  // Free previous STT engine before loading a new one
  await unloadNeuralStt();
  const t0 = Date.now();
  const engine = await sdk.createSTT({
    modelPath: { type: "file", path: modelDir },
    modelType: "whisper",
    preferInt8: true,
    provider: "cpu",
    numThreads: 2, // Optimal on Dimensity 6100 (2xA76) — avoids slow A55 sync barriers
    modelOptions: {
      whisper: {
        ...(langCode ? { language: langCode } : {}),
        task: "transcribe",
      },
    },
  });
  const initMs = Date.now() - t0;
  activeSttEngine = engine;
  activeSttModelId = modelId;
  activeSttLang = langCode;
  return { engine, cacheHit: false, initMs };
};

export const warmSttEngine = async (modelId = "whisper-tiny", language = "auto") => {
  try {
    if (!isSherpaNativeAvailable() || !modelId) return false;
    const langCode = language === "hi" ? "hi" : language === "en" ? "en" : "";
    if (activeSttEngine && activeSttModelId === modelId && activeSttLang === langCode) {
      return true; // Already warm — avoid cold reload after background bounce!
    }
    const { initMs, cacheHit } = await ensureSttEngine(modelId, language);
    if (!cacheHit) console.log(`[sherpa:stt] warmed model=${modelId} lang=${language} init_ms=${initMs}`);
    return true;
  } catch (err) {
    console.warn("[sherpa:stt] warm skipped:", err?.message || err);
    return false;
  }
};

export const transcribeOfflineWav = async (audioUri, modelId = "whisper-tiny", language = "auto") => {
  const t0 = Date.now();
  try {
    const { engine } = await ensureSttEngine(modelId, language);
    let path = String(audioUri || "").replace(/^file:\/\//i, "");
    if (!/\.wav$/i.test(path)) {
      const audioSdk = getAudioSdk();
      if (!audioSdk?.convertAudioToWav16k) {
        console.warn("[sherpa:stt] non-WAV input & convertAudioToWav16k unavailable:", path);
        return { ok: false, text: "", reason: "wav_converter_unavailable", sttMs: Date.now() - t0 };
      }
      const wavOut = `${String(LegacyFS.cacheDirectory || "").replace(/^file:\/\//i, "")}flowos-stt-16k.wav`;
      await audioSdk.convertAudioToWav16k(path, wavOut);
      path = wavOut;
    }
    const res = await engine.transcribeFile(path);
    const text = String(res?.text || "").trim();
    return {
      ok: Boolean(text),
      text,
      lang: res?.lang || language,
      sttMs: Date.now() - t0,
      reason: text ? "" : "no_match",
    };
  } catch (err) {
    console.warn(`[sherpa:stt] error model=${modelId} lang=${language} ms=${Date.now() - t0} msg=${err?.message || err}`);
    return { ok: false, text: "", reason: err?.message || "sherpa_stt_error", sttMs: Date.now() - t0 };
  }
};

let activePcmStopper = null;
let activePcmFinisher = null;

/** Abort and discard current PCM recording (barge-in / stop session). */
export const stopActivePcmCapture = async () => {
  activePcmFinisher = null;
  const fn = activePcmStopper;
  activePcmStopper = null;
  if (fn) {
    try { await fn(); } catch { /* safe ignore */ }
  }
};

/** Manually stop recording NOW and transcribe captured speech (0ms trailing VAD wait). */
export const finishActivePcmCapture = () => {
  const fn = activePcmFinisher;
  if (!fn) return false;
  try { fn(); return true; } catch { return false; }
};

/**
 * Direct zero-FFmpeg 16 kHz mono PCM capture + adaptive floor-relative VAD + Whisper dedup.
 */
export const captureAndTranscribePcm = async ({
  modelId = "whisper-tiny",
  language = "auto",
  maxMs = 8000,
  silenceMs = 480,
  abortSignal = null,
} = {}) => {
  const audioSdk = getAudioSdk();
  if (!audioSdk?.createPcmLiveStream) {
    return { ok: false, text: "", reason: "pcm_stream_unavailable", sttMs: 0, recordMs: 0 };
  }

  const tCaptureStart = Date.now();
  try { await enableSessionMicRouting(); } catch { /* fallback to phone mic */ }

  const stream = audioSdk.createPcmLiveStream({ sampleRate: PCM_SAMPLE_RATE, channelCount: 1 });
  const chunks = [];
  let totalSamples = 0;
  let speechDetected = false;
  let manualCut = false;
  let speechSamples = 0;
  let firstSpeechAt = 0;
  let lastSpeechAt = 0;
  let peakDb = -100;
  let floorSum = 0;
  let floorCount = 0;
  let unsubData = null;
  let unsubErr = null;
  let finished = false;
  let errorMsg = "";

  const pcmResult = await new Promise((resolve) => {
    let maxTimer = null;
    let pollTimer = null;

    const cleanupAndResolve = async (aborted = false) => {
      if (finished) return;
      finished = true;
      activePcmStopper = null;
      activePcmFinisher = null;
      if (maxTimer) clearTimeout(maxTimer);
      if (pollTimer) clearInterval(pollTimer);
      try { unsubData?.(); } catch { /* ignore */ }
      try { unsubErr?.(); } catch { /* ignore */ }
      try { await stream.stop(); } catch { /* ignore */ }
      resolve({ aborted, errorMsg });
    };

    activePcmStopper = () => cleanupAndResolve(true);
    activePcmFinisher = () => {
      manualCut = true;
      if (totalSamples > 0) speechDetected = true;
      cleanupAndResolve(false);
    };
    if (abortSignal?.aborted) { cleanupAndResolve(true); return; }
    if (abortSignal?.addEventListener) {
      abortSignal.addEventListener("abort", () => { cleanupAndResolve(true); }, { once: true });
    }

    unsubData = stream.onData((samples) => {
      if (finished || !samples?.length) return;
      const db = chunkRmsDb(samples);
      if (db > peakDb) peakDb = db;
      const now = Date.now();

      if (!speechDetected && floorCount < 8 && db > -90 && db < -34) {
        floorSum += db;
        floorCount += 1;
      }
      const floorDb = floorCount >= 2 ? floorSum / floorCount : PCM_DEFAULT_FLOOR_DB;
      const { onsetDb, silenceDb } = computeAdaptiveThresholds(floorDb);

      if (db >= onsetDb) {
        speechSamples += samples.length;
        if (!speechDetected && speechSamples >= MIN_SPEECH_ONSET_SAMPLES) {
          speechDetected = true;
          firstSpeechAt = now;
        }
        lastSpeechAt = now;
      } else if (speechDetected && db >= silenceDb) {
        lastSpeechAt = now;
      } else if (!speechDetected) {
        speechSamples = Math.max(0, speechSamples - Math.round(samples.length * 0.5));
      }

      if (totalSamples < MAX_PCM_SAMPLES) {
        chunks.push(samples);
        totalSamples += samples.length;
      }
    });

    unsubErr = stream.onError((msg) => {
      errorMsg = String(msg || "pcm_stream_error");
      cleanupAndResolve(false);
    });

    maxTimer = setTimeout(() => cleanupAndResolve(false), Math.max(2500, maxMs));
    pollTimer = setInterval(() => {
      if (finished) return;
      const now = Date.now();
      if (speechDetected) {
        const utteranceMs = now - firstSpeechAt;
        if (utteranceMs >= MIN_UTTERANCE_MS && now - lastSpeechAt >= silenceMs) {
          cleanupAndResolve(false);
        }
      } else if (now - tCaptureStart >= PCM_ONSET_WAIT_MS) {
        cleanupAndResolve(false);
      }
    }, 100);

    Promise.resolve(stream.start()).catch((err) => {
      errorMsg = err?.message || "pcm_start_failed";
      cleanupAndResolve(false);
    });
  });

  const speechStartMs = firstSpeechAt > 0 ? firstSpeechAt : tCaptureStart;
  const speechEndMs = Date.now();
  const recordMs = speechEndMs - tCaptureStart;
  const floorEst = floorCount >= 2 ? floorSum / floorCount : PCM_DEFAULT_FLOOR_DB;
  try { await disableSessionMicRouting(); } catch { /* safe ignore */ }

  if (pcmResult.aborted) {
    return { ok: false, aborted: true, text: "", reason: "aborted", sttMs: 0, recordMs, speechStartMs, speechEndMs };
  }
  if (pcmResult.errorMsg) {
    console.warn(`[sherpa:pcm] error msg=${pcmResult.errorMsg} record_ms=${recordMs}`);
    return { ok: false, text: "", reason: pcmResult.errorMsg, sttMs: 0, recordMs, speechStartMs, speechEndMs };
  }
  if (!speechDetected || totalSamples < MIN_TRIMMED_SAMPLES) {
    console.log(`[sherpa:pcm] samples=${totalSamples} record_ms=${recordMs} peak_db=${peakDb.toFixed(1)} floor_db=${floorEst.toFixed(1)} speech=${speechDetected} stt_ms=0 chars=0`);
    return { ok: false, text: "", reason: "no_speech", sttMs: 0, recordMs, speechStartMs, speechEndMs };
  }

  const rawBuf = new Float32Array(totalSamples);
  let offset = 0;
  for (const c of chunks) {
    const copyLen = Math.min(c.length, totalSamples - offset);
    rawBuf.set(copyLen === c.length ? c : c.subarray(0, copyLen), offset);
    offset += copyLen;
  }
  const { trimStart, trimEnd, trimmedLen, trimPct, trimThreshDb } = trimPcmAdaptive(rawBuf, totalSamples, floorEst, PCM_SAMPLE_RATE);
  if (trimmedLen < MIN_TRIMMED_SAMPLES) {
    console.log(`[sherpa:pcm] raw=${totalSamples} trimmed=${trimmedLen} trim_pct=${trimPct} thresh_db=${trimThreshDb.toFixed(1)} record_ms=${recordMs} peak_db=${peakDb.toFixed(1)} floor_db=${floorEst.toFixed(1)} skip=too_short stt_ms=0 chars=0`);
    return { ok: false, text: "", reason: "no_speech", sttMs: 0, recordMs, trimPct, speechStartMs, speechEndMs };
  }
  const merged = new Array(trimmedLen);
  for (let i = 0; i < trimmedLen; i += 1) merged[i] = rawBuf[trimStart + i];

  const tStt = Date.now();
  try {
    const { engine, cacheHit, initMs } = await ensureSttEngine(modelId, language);
    const res = await engine.transcribeSamples(merged, PCM_SAMPLE_RATE);
    const rawText = String(res?.text || "").trim();
    const { text, deduped } = dedupeWhisperTranscript(rawText, 200);
    const alphaLen = text.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, "").length;
    const sttMs = Date.now() - tStt;
    console.log(`[sherpa:pcm] raw=${totalSamples} trimmed=${trimmedLen} trim_pct=${trimPct} thresh_db=${trimThreshDb.toFixed(1)} record_ms=${recordMs} peak_db=${peakDb.toFixed(1)} floor_db=${floorEst.toFixed(1)} manual=${manualCut} dedup=${deduped} stt_cache=${cacheHit ? "hit" : "miss"} init_ms=${initMs} stt_ms=${sttMs} chars=${text.length}`);
    if (alphaLen < 2) {
      return { ok: false, text: "", lang: res?.lang || language, reason: "no_speech", sttMs, recordMs, trimPct, deduped, speechStartMs, speechEndMs };
    }
    return { ok: true, text, lang: res?.lang || language, reason: "", sttMs, recordMs, trimPct, deduped, speechStartMs, speechEndMs };
  } catch (err) {
    const sttMs = Date.now() - tStt;
    console.warn(`[sherpa:pcm] transcribe error ms=${sttMs} msg=${err?.message || err}`);
    return { ok: false, text: "", reason: err?.message || "transcribe_samples_error", sttMs, recordMs, trimPct, speechStartMs, speechEndMs };
  }
};
