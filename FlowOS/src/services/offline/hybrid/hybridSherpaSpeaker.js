/**
 * Hybrid Voice Output Adapter (online Gemini brain + local Sherpa-ONNX TTS voice).
 * Lazy-loads ONLY the Sherpa TTS engine pool — NEVER loads LFM 2.5 in online Hybrid mode!
 */
import { getLocalConfigSync } from "../core/offlineModeStore";
import { getVoiceManifest, getVoiceModelMeta } from "../sherpa/localVoiceModelManager";
import { isSherpaNativeAvailable } from "../sherpa/sherpaAvailability";
import {
  destroyAllTtsEngines,
  playPooledAudioTrack,
  roundSpeedKey,
  stopAllPcmPlayers,
} from "../sherpa/sherpaTtsPool";

let activeRunId = 0;
let isSpeakingHybrid = false;

/**
 * Splits long replies cleanly at sentence/clause boundaries (~18-30 words)
 * so first clause plays fast and barge-in stops remaining clauses instantly.
 */
export const splitForLocalSherpa = (rawText = "", { maxWords = 28 } = {}) => {
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [clean];

  const sentences = clean.split(/(?<=[.।?!])\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  let buf = [];
  let bufWords = 0;
  for (const s of sentences) {
    const sw = s.split(/\s+/).filter(Boolean);
    if (sw.length > maxWords) {
      if (buf.length) { out.push(buf.join(" ")); buf = []; bufWords = 0; }
      for (let i = 0; i < sw.length; i += maxWords) out.push(sw.slice(i, i + maxWords).join(" "));
      continue;
    }
    if (bufWords > 0 && bufWords + sw.length > maxWords) {
      out.push(buf.join(" "));
      buf = [s];
      bufWords = sw.length;
    } else {
      buf.push(s);
      bufWords += sw.length;
    }
  }
  if (buf.length) out.push(buf.join(" "));
  return out.filter(Boolean);
};

/**
 * Checks real downloaded Sherpa TTS voice models on disk (never fakes ready:true!).
 */
export const getLocalSherpaVoiceReadiness = async ({
  getManifestFn = getVoiceManifest,
  getConfigFn = getLocalConfigSync,
  getMetaFn = getVoiceModelMeta,
} = {}) => {
  try {
    const manifest = (await getManifestFn()) || {};
    const cfg = getConfigFn() || {};
    const hiId = cfg.voiceModels?.hindiVoiceId || "hi_IN-rohan-medium";
    const enId = cfg.voiceModels?.englishVoiceId || "en_US-ryan-medium";
    const hasHindi = Boolean(manifest[hiId]);
    const hasEnglish = Boolean(manifest[enId]);
    if (!hasHindi && !hasEnglish) {
      return { ready: false, voiceId: null, voiceLabel: "", hasHindi: false, hasEnglish: false, isEnglishOnly: false };
    }
    const primaryId = hasEnglish ? enId : hiId;
    const meta = getMetaFn?.(primaryId);
    const voiceLabel = meta?.name || primaryId;
    return {
      ready: true,
      voiceId: primaryId,
      voiceLabel,
      hasHindi,
      hasEnglish,
      isEnglishOnly: hasEnglish && !hasHindi,
      rateBucket: roundSpeedKey(cfg.tts?.rate ?? 1.0),
    };
  } catch {
    return { ready: false, voiceId: null, voiceLabel: "", hasHindi: false, hasEnglish: false, isEnglishOnly: false };
  }
};

export const stopLocalSherpa = async ({ stopPlayersFn = stopAllPcmPlayers } = {}) => {
  activeRunId += 1;
  isSpeakingHybrid = false;
  try { await stopPlayersFn(); } catch { /* safe ignore */ }
};

export const isLocalSherpaSpeaking = () => isSpeakingHybrid;

let cachedTtsSdk = undefined;
const lazyLoadSherpaSdk = () => {
  if (!isSherpaNativeAvailable()) return null;
  if (cachedTtsSdk !== undefined) return cachedTtsSdk;
  try {
    const mod = require("react-native-sherpa-onnx/tts");
    cachedTtsSdk = mod?.default?.createStreamingTTS || mod?.default?.createTTS ? mod.default : mod;
  } catch (err) {
    console.warn("[hybrid:voice] failed to require react-native-sherpa-onnx/tts:", err?.message || String(err));
    cachedTtsSdk = null;
  }
  return cachedTtsSdk;
};

/**
 * Speaks text clause-by-clause through the lazy-loaded Sherpa-ONNX TTS pool (ZERO LFM 2.5 load!).
 * Immediately cancels queued clauses on stopLocalSherpa(), barge-in, or a newer reply.
 */
export const speakWithLocalSherpa = async (
  rawText,
  {
    rate = null,
    voiceId = null,
    onStart = null,
    onDone = null,
    onInterrupt = null,
    deps = {},
  } = {}
) => {
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!clean) return { ok: false, reason: "empty_text" };

  const myRun = ++activeRunId;
  const isAborted = () => myRun !== activeRunId;
  const cfg = (deps.getConfigFn || getLocalConfigSync)() || {};
  const speed = roundSpeedKey(rate ?? cfg.tts?.rate ?? 1.0);
  const clauses = splitForLocalSherpa(clean);

  const playClause = deps.playClauseFn || (async (clause, targetVoiceId) => {
    const sdk = (deps.getSdkFn || lazyLoadSherpaSdk)();
    if (!sdk) return { ok: false, reason: "sherpa_unavailable" };
    return playPooledAudioTrack(sdk, clause, targetVoiceId, null, { speed, isAborted });
  });

  const targetVoiceId = voiceId || (await getLocalSherpaVoiceReadiness(deps)).voiceId;
  if (!targetVoiceId) {
    console.warn("[hybrid:voice] synth_ms=0 play_ok=false err=no_local_sherpa_voice");
    return { ok: false, reason: "no_local_sherpa_voice" };
  }

  isSpeakingHybrid = true;
  const tStart = Date.now();
  try { onStart?.({ voiceId: targetVoiceId, clauses: clauses.length, rate: speed }); } catch { /* non-fatal */ }

  let playedClauses = 0;
  let totalSynthMs = 0;
  try {
    for (let i = 0; i < clauses.length; i += 1) {
      if (isAborted()) {
        try { onInterrupt?.(); } catch { /* non-fatal */ }
        return { ok: false, aborted: true, playedClauses, voiceId: targetVoiceId };
      }
      const res = await playClause(clauses[i], targetVoiceId);
      totalSynthMs += Number(res?.genMs) || 0;
      if (isAborted() || res?.aborted) {
        try { onInterrupt?.(); } catch { /* non-fatal */ }
        return { ok: false, aborted: true, playedClauses, voiceId: targetVoiceId };
      }
      if (!res?.ok) {
        const errMsg = res?.reason || "sherpa_play_error";
        console.warn(`[hybrid:voice] synth_ms=${totalSynthMs} play_ok=false err=${errMsg}`);
        return { ok: false, reason: errMsg, playedClauses, voiceId: targetVoiceId };
      }
      playedClauses += 1;
    }
    console.log(`[hybrid:voice] synth_ms=${totalSynthMs} play_ok=true err=none total_ms=${Date.now() - tStart} clauses=${playedClauses} voiceId=${targetVoiceId}`);
    return { ok: true, playedClauses, clauses: clauses.length, voiceId: targetVoiceId, rate: speed, synthMs: totalSynthMs };
  } catch (err) {
    const errMsg = err?.message || String(err);
    console.warn(`[hybrid:voice] synth_ms=${totalSynthMs} play_ok=false err=${errMsg}`);
    return { ok: false, reason: errMsg, playedClauses, voiceId: targetVoiceId };
  } finally {
    if (myRun === activeRunId) {
      isSpeakingHybrid = false;
      try { onDone?.(); } catch { /* non-fatal */ }
    }
  }
};

/**
 * Releases warm Sherpa TTS handles when switching back to cloud_neural while online.
 */
export const releaseLocalSherpaIfUnused = async ({ isOfflineMode = false, destroyFn = destroyAllTtsEngines } = {}) => {
  await stopLocalSherpa();
  if (!isOfflineMode) {
    try { await destroyFn(); } catch { /* safe ignore */ }
    return true;
  }
  return false;
};
