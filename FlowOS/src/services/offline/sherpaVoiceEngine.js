import * as LegacyFS from "expo-file-system/legacy";
import { getInstalledModelPath } from "./localVoiceModelManager";
import { isSherpaNativeAvailable } from "./sherpaAvailability";

const ENV_HZ = 35;

let cachedTtsSdk = undefined;
let cachedSttSdk = undefined;
let activeTtsEngine = null;
let activeTtsModelId = null;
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

export const isSherpaAvailable = () => isSherpaNativeAvailable();

export const unloadNeuralTts = async () => {
  if (!activeTtsEngine) return;
  const eng = activeTtsEngine;
  activeTtsEngine = null;
  activeTtsModelId = null;
  try { await eng.destroy(); } catch { /* safe ignore */ }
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

const ensureTtsEngine = async (modelId) => {
  const sdk = getTtsSdk();
  if (!sdk?.createTTS) throw new Error("sherpa-onnx TTS not compiled in this APK");
  if (activeTtsEngine && activeTtsModelId === modelId) return activeTtsEngine;

  const modelDir = await getInstalledModelPath(modelId);
  if (!modelDir) throw new Error(`Voice model ${modelId} not downloaded`);

  // Lazy swap: keep only 1 TTS voice resident in RAM on 6 GB Realme 12x
  await unloadNeuralTts();
  const engine = await sdk.createTTS({
    modelPath: { type: "file", path: modelDir },
    modelType: "vits",
    provider: "cpu",
    numThreads: 2,
  });
  activeTtsEngine = engine;
  activeTtsModelId = modelId;
  return engine;
};

/**
 * Synthesizes text with the given downloaded Piper VITS model, writes a WAV file
 * to cacheDir, and returns { wavUri, durationMs, sampleRate, envelope, synthMs }.
 */
export const synthesizeNeuralToWav = async (text, modelId, { speed = 1.0, outName = "flowos-sherpa.wav" } = {}) => {
  const sdk = getTtsSdk();
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, reason: "empty_text" };
  const t0 = Date.now();
  try {
    const engine = await ensureTtsEngine(modelId);
    const audio = await engine.generateSpeech(clean, { speed: Math.max(0.6, Math.min(1.6, Number(speed) || 1.0)) });
    const samples = audio?.samples || [];
    const sampleRate = Number(audio?.sampleRate) || 22050;
    if (!samples.length) return { ok: false, reason: "empty_samples" };

    const wavPath = `${String(LegacyFS.cacheDirectory || "").replace(/^file:\/\//i, "")}${outName}`;
    await sdk.saveAudioToFile(audio, wavPath);
    const durationMs = Math.round((samples.length / sampleRate) * 1000);
    const envelope = computePcmEnergyEnvelope(samples, sampleRate);
    return {
      ok: true,
      wavUri: `file://${wavPath}`,
      durationMs,
      sampleRate,
      envelope,
      synthMs: Date.now() - t0,
    };
  } catch (err) {
    return { ok: false, reason: err?.message || "sherpa_tts_error", synthMs: Date.now() - t0 };
  }
};

const ensureSttEngine = async (modelId, language = "auto") => {
  const sdk = getSttSdk();
  if (!sdk?.createSTT) throw new Error("sherpa-onnx STT not compiled in this APK");
  const langCode = language === "hi" ? "hi" : language === "en" ? "en" : "";
  if (activeSttEngine && activeSttModelId === modelId && activeSttLang === langCode) {
    return activeSttEngine;
  }

  const modelDir = await getInstalledModelPath(modelId);
  if (!modelDir) throw new Error(`STT model ${modelId} not downloaded`);

  // Free previous STT engine before loading a new one
  await unloadNeuralStt();
  const engine = await sdk.createSTT({
    modelPath: { type: "file", path: modelDir },
    modelType: "whisper",
    preferInt8: true,
    provider: "cpu",
    numThreads: 2,
    modelOptions: {
      whisper: {
        ...(langCode ? { language: langCode } : {}),
        task: "transcribe",
      },
    },
  });
  activeSttEngine = engine;
  activeSttModelId = modelId;
  activeSttLang = langCode;
  return engine;
};

export const transcribeOfflineWav = async (wavUri, modelId = "whisper-tiny", language = "auto") => {
  const t0 = Date.now();
  try {
    const engine = await ensureSttEngine(modelId, language);
    const path = String(wavUri || "").replace(/^file:\/\//i, "");
    const res = await engine.transcribeFile(path);
    return {
      ok: Boolean(res?.text && res.text.trim()),
      text: String(res?.text || "").trim(),
      lang: res?.lang || language,
      sttMs: Date.now() - t0,
    };
  } catch (err) {
    return { ok: false, text: "", reason: err?.message || "sherpa_stt_error", sttMs: Date.now() - t0 };
  }
};
