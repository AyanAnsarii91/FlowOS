import * as Speech from "expo-speech";
import { createAudioPlayer } from "expo-audio";
import { Linking, Platform } from "react-native";

import { buildAccurateVisemeTimeline } from "../../../avatar/engine/lipsync/visemeEngine";
import { inferGestureAndEmotion } from "../../../avatar/engine/lipsync/visemeScheduler";
import { emitExternalSpeechState } from "../../audio/speechService";
import { abandonDuckFocus, requestDuckFocus } from "../../native/voice/audioFocusService";
import { speakFallback as nativeSpeakFallback, stopFallback as nativeStopFallback } from "../../native/voice/voiceService";
import { getLocalConfigSync } from "../core/offlineModeStore";
import { splitHinglishSegments } from "./hinglishScriptRouter";
import { getInstalledModelPath } from "../sherpa/localVoiceModelManager";
import {
  isSherpaAvailable,
  stopActiveAudioTrack,
  synthesizeAndPlayAudioTrack,
  synthesizeNeuralToWav,
} from "../sherpa/sherpaVoiceEngine";
import { cleanSpokenText } from "./ttsClauseBuffer";

const SILENT_SKIP_MS = 200;

let cachedVoices = null;
let speakingNow = false;
let duckHeld = false;
let currentToken = 0;
let activeWavPlayer = null;
let activeWavSub = null;

const cleanupWavPlayer = () => {
  try { activeSubRemove(); } catch { /* ignore */ }
  try { activeWavPlayer?.pause?.(); activeWavPlayer?.remove?.(); } catch { /* ignore */ }
  activeWavPlayer = null;
};

const activeSubRemove = () => {
  if (activeWavSub) {
    activeWavSub.remove?.();
    activeWavSub = null;
  }
};

export const getLocalTtsVoices = async (forceRefresh = false) => {
  if (cachedVoices && !forceRefresh) return cachedVoices;
  try {
    const raw = await Speech.getAvailableVoicesAsync();
    const list = (Array.isArray(raw) ? raw : []).map((v) => ({
      identifier: v.identifier,
      name: v.name || v.identifier,
      language: v.language || "unknown",
      quality: v.quality || "Default",
    }));
    const rank = (v) => {
      const lang = String(v.language || "").toLowerCase();
      if (lang.startsWith("en-in")) return 0;
      if (lang.startsWith("hi-in") || lang === "hi") return 1;
      if (lang.startsWith("en-us")) return 2;
      if (lang.startsWith("en")) return 3;
      return 4;
    };
    list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    cachedVoices = list;
    return list;
  } catch (err) {
    console.warn("[localTts] getAvailableVoices failed:", err?.message);
    return [];
  }
};

export const openAndroidTtsSettings = async () => {
  if (Platform.OS !== "android") return false;
  try { await Linking.sendIntent("com.android.settings.TTS_SETTINGS"); return true; }
  catch { try { await Linking.openSettings(); return true; } catch { return false; } }
};

export const stopLocalSpeech = async (isBargeIn = false) => {
  const wasActive = speakingNow || Boolean(activeWavPlayer);
  currentToken += 1;
  speakingNow = false;
  if (!wasActive && !isBargeIn) return;
  cleanupWavPlayer();
  emitExternalSpeechState(
    isBargeIn ? { phase: "barge_in", isSpeaking: false, amplitude: 0 } : { isSpeaking: false, amplitude: 0 }
  );
  try { await stopActiveAudioTrack(); } catch { /* safe ignore */ }
  try { await Speech.stop(); } catch { /* safe ignore */ }
  try { await nativeStopFallback(); } catch { /* safe ignore */ }
  if (duckHeld) {
    duckHeld = false;
    try { await abandonDuckFocus(); } catch { /* safe ignore */ }
  }
};

export const isLocalTtsSpeaking = () => speakingNow;

const normalizeFallbackLang = (rawLang) => (String(rawLang || "").toLowerCase().startsWith("hi") ? "hi-IN" : "en-IN");
const formatErr = (err) => (!err ? "none" : typeof err === "string" ? err : err?.message || JSON.stringify(err));

const playWavSegment = (wavUri, { text, durationMs, envelope, emotion, token, onPlayingStart }) =>
  new Promise((resolve) => {
    if (token !== currentToken) { resolve({ ok: false, playMs: 0, bufMs: 0 }); return; }
    const setupStart = Date.now();
    let playingStartedAt = 0;
    const built = buildAccurateVisemeTimeline({ text, durationMs });
    const inferred = inferGestureAndEmotion({ text, emotion });
    const prep = {
      timeline: built.timeline,
      durationMs: built.durationMs,
      source: "sherpa_pcm",
      mood: inferred.emotion,
      energy: 1.0,
      energyEnv: envelope && envelope.length ? envelope : null,
      emotion: inferred.emotion,
      gesture: inferred.gesture,
    };
    emitExternalSpeechState({ phase: "prepare", ...prep });

    try {
      cleanupWavPlayer();
      const player = createAudioPlayer({ uri: wavUri });
      activeWavPlayer = player;
      let started = false;
      let done = false;
      let finishScheduled = false;
      let lastAnchor = 0;
      let fallbackStartTimer = null;
      let safetyDoneTimer = null;
      let tailTimer = null;

      const teardown = (ok) => {
        if (done) return;
        done = true;
        if (fallbackStartTimer) clearTimeout(fallbackStartTimer);
        if (safetyDoneTimer) clearTimeout(safetyDoneTimer);
        if (tailTimer) clearTimeout(tailTimer);
        const endNow = Date.now();
        const bufMs = playingStartedAt ? playingStartedAt - setupStart : endNow - setupStart;
        const playMs = playingStartedAt ? endNow - playingStartedAt : 0;
        cleanupWavPlayer();
        emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
        resolve({ ok, playMs, bufMs });
      };

      // Guard against Android ExoPlayer firing didJustFinish before AudioTrack drains final PCM tail
      const scheduleFinish = (ok) => {
        if (done || finishScheduled) return;
        finishScheduled = true;
        if (token !== currentToken) { teardown(false); return; }
        const playedSoFar = playingStartedAt ? Date.now() - playingStartedAt : 0;
        const missingMs = durationMs > 0 ? Math.max(0, (durationMs - 40) - playedSoFar) : 0;
        const waitMs = Math.min(380, missingMs) + 120; // safety floor + ~120ms natural tail
        tailTimer = setTimeout(() => teardown(ok), waitMs);
      };

      const markStarted = (posMs = 0) => {
        if (started || done) return;
        started = true;
        playingStartedAt = Date.now();
        lastAnchor = playingStartedAt;
        onPlayingStart?.();
        emitExternalSpeechState({ isSpeaking: true, positionMs: posMs, ...prep });
      };

      activeWavSub = player.addListener("playbackStatusUpdate", (status) => {
        if (token !== currentToken) { teardown(false); return; }
        const curSec = typeof status?.currentTime === "number" ? status.currentTime : 0;
        const durSec = typeof status?.duration === "number" && status.duration > 0 ? status.duration : durationMs / 1000;
        const posMs = Math.max(0, Math.round(curSec * 1000));
        if (status?.playing && !started) {
          markStarted(posMs);
        } else if (started && status?.playing && Date.now() - lastAnchor >= 160) {
          lastAnchor = Date.now();
          emitExternalSpeechState({ phase: "anchor", positionMs: posMs });
        }
        if (status?.didJustFinish || (started && status?.playing === false && durSec > 0 && curSec >= durSec - 0.05)) {
          scheduleFinish(true);
        }
      });

      // Wait up to 750ms for real ExoPlayer playing event so lip-sync clock stays tight
      fallbackStartTimer = setTimeout(() => markStarted(0), 750);
      safetyDoneTimer = setTimeout(() => scheduleFinish(true), Math.max(2000, durationMs + 2200));
      player.play();
    } catch {
      resolve({ ok: false, playMs: 0, bufMs: Date.now() - setupStart });
    }
  });

const trySherpaNeuralSpeech = async (clean, localCfg, emotion, token, onFirstAudioStart, cachedVoicePaths = null) => {
  if (!isSherpaAvailable()) return { used: false };
  const tPre = Date.now();
  const vm = localCfg.voiceModels || {};
  let hiPath = cachedVoicePaths?.hiPath;
  let enPath = cachedVoicePaths?.enPath;
  if (hiPath === undefined && enPath === undefined) {
    [hiPath, enPath] = await Promise.all([
      getInstalledModelPath(vm.hindiVoiceId || "hi_IN-rohan-medium"),
      getInstalledModelPath(vm.englishVoiceId || "en_US-ryan-medium"),
    ]);
  }
  if (!hiPath && !enPath) return { used: false };
  if (token !== currentToken) return { used: true, ok: false, aborted: true, synthMs: 0, bufMs: 0, playMs: 0 };

  const segments = splitHinglishSegments(clean, hiPath ? "hi" : "en");
  if (!segments.length) return { used: false };

  const speed = Math.max(0.6, Math.min(1.6, Number(localCfg.tts?.rate) || 1.0));
  let totalSynthMs = 0;
  let totalBufMs = 0;
  let totalPlayMs = 0;
  let lastDriftMs = 0;
  let notifiedStart = false;
  let cacheStatus = "hit";
  let tier0Status = "miss";
  let ttsMode = "audiotrack";
  speakingNow = true;
  if (!duckHeld) {
    duckHeld = true;
    requestDuckFocus().catch(() => {});
  }
  const preMs = Date.now() - tPre;
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    console.log(`[localTts:pre] pre_ms=${preMs} cached_paths=${Boolean(cachedVoicePaths)} segs=${segments.length}`);
  }

  for (let i = 0; i < segments.length; i += 1) {
    if (token !== currentToken) break;
    const seg = segments[i];
    if (seg.lang === "en" && !enPath && hiPath) {
      console.warn(`[offline:tts] voice_lang_mismatch target=hi_only chars=${seg.text.length} text="${seg.text.slice(0, 60)}"`);
    }
    const targetId = seg.lang === "hi"
      ? (hiPath ? vm.hindiVoiceId : vm.englishVoiceId)
      : (enPath ? vm.englishVoiceId : vm.hindiVoiceId);

    // Primary: Direct native AudioTrack PCM (zero temp WAV write, zero ExoPlayer setup!)
    const builtCache = { prep: null };
    const trackRes = await synthesizeAndPlayAudioTrack(seg.text, targetId, {
      speed,
      isAborted: () => token !== currentToken,
      onPrepared: ({ durationMs, envelope }) => {
        const built = buildAccurateVisemeTimeline({ text: seg.text, durationMs });
        const inferred = inferGestureAndEmotion({ text: seg.text, emotion });
        builtCache.prep = {
          timeline: built.timeline,
          durationMs: built.durationMs,
          source: "sherpa_pcm",
          mood: inferred.emotion,
          energy: 1.0,
          energyEnv: envelope && envelope.length ? envelope : null,
          emotion: inferred.emotion,
          gesture: inferred.gesture,
        };
        emitExternalSpeechState({ phase: "prepare", ...builtCache.prep });
      },
      onExtendLipSync: ({ offsetMs, totalDurationMs, clause2DurationMs, appendEnvelope, appendText }) => {
        const ext = buildAccurateVisemeTimeline({ text: appendText || "", durationMs: clause2DurationMs || 0 });
        const shifted = (ext.timeline || []).map((f) => ({ ...f, t: (Number(f.t) || 0) + (Number(offsetMs) || 0) }));
        emitExternalSpeechState({ phase: "extend", durationMs: totalDurationMs, appendEnv: appendEnvelope || null, appendTimeline: shifted });
      },
      onFirstAudio: () => {
        if (builtCache.prep) {
          emitExternalSpeechState({ isSpeaking: true, positionMs: 0, ...builtCache.prep });
        }
        if (!notifiedStart) {
          notifiedStart = true;
          onFirstAudioStart?.("sherpa");
        }
      },
    });
    if (trackRes.ok || trackRes.aborted) {
      emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
      if (trackRes.cacheHit === false) cacheStatus = "miss";
      if (trackRes.tier0Hit) tier0Status = "hit";
      totalSynthMs += (trackRes.genMs || 0) + (trackRes.envMs || 0);
      totalPlayMs += trackRes.playMs || 0;
      lastDriftMs = trackRes.endDriftMs || 0;
      if (trackRes.aborted || token !== currentToken) {
        speakingNow = false;
        if (duckHeld) { duckHeld = false; abandonDuckFocus().catch(() => {}); }
        return { used: true, ok: false, aborted: true, ttsMode, synthMs: totalSynthMs, bufMs: totalBufMs, playMs: totalPlayMs, endDriftMs: lastDriftMs, ttsCache: cacheStatus, tier0Cache: tier0Status };
      }
      continue;
    }

    // Fallback: WAV + expo-audio only if AudioTrack failed/unavailable
    ttsMode = "wav";
    const synth = await synthesizeNeuralToWav(seg.text, targetId, { speed, outName: `flowos-sherpa-${i}.wav` });
    if (synth.cacheHit === false) cacheStatus = "miss";
    if (token !== currentToken) {
      speakingNow = false;
      abandonDuckFocus().catch(() => {});
      return { used: true, ok: false, aborted: true, ttsMode, synthMs: totalSynthMs, bufMs: totalBufMs, playMs: totalPlayMs, endDriftMs: lastDriftMs, ttsCache: cacheStatus, tier0Cache: tier0Status };
    }
    if (!synth.ok) {
      if (i === 0) { speakingNow = false; return { used: false, reason: synth.reason }; }
      break;
    }
    totalSynthMs += synth.synthMs || 0;
    const played = await playWavSegment(synth.wavUri, {
      text: seg.text,
      durationMs: synth.durationMs,
      envelope: synth.envelope,
      emotion,
      token,
      onPlayingStart: () => {
        if (!notifiedStart) {
          notifiedStart = true;
          onFirstAudioStart?.("sherpa");
        }
      },
    });
    totalBufMs += played.bufMs || 0;
    totalPlayMs += played.playMs || 0;
    lastDriftMs = Math.round((played.playMs || 0) - (synth.durationMs || 0));
  }

  speakingNow = false;
  if (duckHeld) { duckHeld = false; abandonDuckFocus().catch(() => {}); }
  console.log(`[localTts:sherpa] done mode=${ttsMode} segments=${segments.length} cache=${cacheStatus} tier0=${tier0Status} pre_ms=${preMs} synth_ms=${totalSynthMs} buf_ms=${totalBufMs} play_ms=${totalPlayMs} end_drift_ms=${lastDriftMs} cloud_calls=0`);
  return { used: true, ok: true, ttsMode, synthMs: totalSynthMs, bufMs: totalBufMs, playMs: totalPlayMs, endDriftMs: lastDriftMs, segments: segments.length, ttsCache: cacheStatus, tier0Cache: tier0Status };
};

/**
 * Offline TTS priority chain (isolated from online cloud mode):
 * 1. Downloaded sherpa-onnx Piper VITS neural voices (direct AudioTrack PCM, lazy Tier 0 cache)
 * 2. expo-speech (with silent-skip retry + full diagnostics)
 * 3. FlowTtsFallbackModule.speakFallback() (offline mode ONLY)
 */
export const speakLocalOffline = async (text, { emotion = "neutral", onStart, onDone, onError, isAborted = null, skipPreStop = false, voicePaths = null } = {}) => {
  const clean = cleanSpokenText(text);
  if (!clean) { onDone?.({ engine: "none", ttsMode: "none", synthMs: 0, bufMs: 0, playMs: 0, endDriftMs: 0 }); return { ok: false, reason: "empty_text", startMs: 0 }; }
  if (isAborted?.()) { onDone?.({ engine: "none", ttsMode: "none", aborted: true, synthMs: 0, bufMs: 0, playMs: 0, endDriftMs: 0 }); return { ok: false, aborted: true }; }

  // Skip expensive binder stops when nothing is currently playing!
  if (!skipPreStop && (speakingNow || activeWavPlayer)) await stopLocalSpeech(false);
  else currentToken += 1;
  if (isAborted?.()) { onDone?.({ engine: "none", ttsMode: "none", aborted: true, synthMs: 0, bufMs: 0, playMs: 0, endDriftMs: 0 }); return { ok: false, aborted: true }; }
  const token = currentToken;
  const localCfg = getLocalConfigSync();
  const cfg = localCfg.tts || {};

  // Priority 1: sherpa-onnx neural HI/EN voices when installed
  const neural = await trySherpaNeuralSpeech(clean, localCfg, emotion, token, () => onStart?.(0, "sherpa"), voicePaths);
  if (neural.used) {
    const info = {
      ok: Boolean(neural.ok),
      engine: "sherpa_onnx",
      ttsMode: neural.ttsMode || "audiotrack",
      aborted: Boolean(neural.aborted),
      synthMs: neural.synthMs || 0,
      bufMs: neural.bufMs || 0,
      playMs: neural.playMs || 0,
      endDriftMs: neural.endDriftMs || 0,
      segments: neural.segments || 0,
      ttsCache: neural.ttsCache || "hit",
      tier0Cache: neural.tier0Cache || "miss",
    };
    onDone?.(info);
    return info;
  }
  if (token !== currentToken || isAborted?.()) {
    onDone?.({ engine: "none", aborted: true, synthMs: 0, playMs: 0 });
    return { ok: false, aborted: true };
  }

  // Priority 2 & 3: expo-speech -> default voice retry -> FlowTtsFallback (offline only)
  const allowNativeFallback = localCfg.engineMode !== "cloud" || cfg.speakMode === "force_local";
  const rate = Math.max(0.5, Math.min(1.8, Number(cfg.rate) || 0.98));
  const pitch = Math.max(0.5, Math.min(1.6, Number(cfg.pitch) || 1.0));
  const volume = Math.max(0, Math.min(1, typeof cfg.volume === "number" ? cfg.volume : 1.0));
  const primaryLang = cfg.language || "en-IN";
  const fallbackLang = normalizeFallbackLang(primaryLang);
  const estDurationMs = Math.max(900, Math.round((clean.length * 64) / rate));
  const built = buildAccurateVisemeTimeline({ text: clean, durationMs: estDurationMs });
  const inferred = inferGestureAndEmotion({ text: clean, emotion });

  const emitLipStart = () => {
    const payload = { timeline: built.timeline, durationMs: built.durationMs, source: "fallback", mood: inferred.emotion, energy: 1.0, emotion: inferred.emotion, gesture: inferred.gesture };
    emitExternalSpeechState({ phase: "prepare", ...payload });
    emitExternalSpeechState({ isSpeaking: true, positionMs: 0, ...payload });
  };

  const runNativeFallback = async (reason) => {
    if (token !== currentToken) return;
    if (!allowNativeFallback) {
      console.warn(`[localTts] native fallback skipped (mode=cloud) reason=${reason}`);
      onError?.(new Error(reason));
      return;
    }
    requestDuckFocus().catch(() => {});
    emitLipStart();
    speakingNow = true;
    const fbRes = await nativeSpeakFallback(clean, fallbackLang);
    console.log(`[localTts] FlowTtsFallback ok=${Boolean(fbRes?.ok)} speaking=${Boolean(fbRes?.speaking)} reason=${fbRes?.reason || "none"}`);
    if (!fbRes?.ok) {
      speakingNow = false;
      abandonDuckFocus().catch(() => {});
      emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
      onError?.(new Error(fbRes?.reason || "native_tts_failed"));
      return;
    }
    onStart?.(0, "fallback");
    setTimeout(() => {
      if (token !== currentToken) return;
      speakingNow = false;
      abandonDuckFocus().catch(() => {});
      emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
      onDone?.({ engine: "fallback", synthMs: 0, playMs: built.durationMs });
    }, built.durationMs);
  };

  const runAttempt = ({ attempt, voice, language }) => {
    if (token !== currentToken) return;
    const startedAt = Date.now();
    let audioStartedAt = 0;
    let startLatencyMs = 0;
    let sawBoundary = false;
    let settled = false;

    const retryOrFallback = (reason, errObj = null) => {
      if (settled || token !== currentToken) return;
      settled = true;
      speakingNow = false;
      abandonDuckFocus().catch(() => {});
      if (attempt === 1) {
        const nextLang = voice ? fallbackLang : (fallbackLang === "hi-IN" ? "en-IN" : "hi-IN");
        console.warn(`[localTts] attempt=1 failed voice=${voice || "default"} lang=${language} reason=${reason} err=${formatErr(errObj)} -> retry lang=${nextLang}`);
        runAttempt({ attempt: 2, voice: undefined, language: nextLang });
        return;
      }
      console.warn(`[localTts] attempt=2 failed voice=default lang=${language} reason=${reason} err=${formatErr(errObj)}`);
      runNativeFallback(reason);
    };

    console.log(`[localTts] speak attempt=${attempt} voice=${voice || "default"} language=${language} rate=${rate} pitch=${pitch} volume=${volume}`);
    const opts = {
      language, rate, pitch, volume,
      onStart: () => {
        if (token !== currentToken || settled) return;
        speakingNow = true;
        audioStartedAt = Date.now();
        startLatencyMs = audioStartedAt - startedAt;
        requestDuckFocus().catch(() => {});
        emitLipStart();
        onStart?.(startLatencyMs);
      },
      onBoundary: (ev) => {
        if (token !== currentToken || !speakingNow) return;
        const idx = Number(ev?.charIndex);
        if (Number.isFinite(idx) && idx >= 0 && clean.length > 0) {
          sawBoundary = true;
          emitExternalSpeechState({ phase: "anchor", positionMs: Math.round((idx / clean.length) * built.durationMs) });
        }
      },
      onDone: () => {
        if (token !== currentToken || settled) return;
        const dur = audioStartedAt > 0 ? Date.now() - audioStartedAt : Date.now() - startedAt;
        if (dur < SILENT_SKIP_MS) { retryOrFallback(`silent_skip_${dur}ms`); return; }
        settled = true; speakingNow = false;
        abandonDuckFocus().catch(() => {});
        emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
        console.log(`[localTts] done attempt=${attempt} voice=${voice || "default"} language=${language} rate=${rate} pitch=${pitch} volume=${volume} start_ms=${startLatencyMs} actual_dur_ms=${dur} onBoundary=${sawBoundary} cloud_calls=0`);
        onDone?.({ engine: "expo_speech", synthMs: startLatencyMs, playMs: dur });
      },
      onStopped: () => {
        if (token !== currentToken || settled) return;
        settled = true; speakingNow = false;
        abandonDuckFocus().catch(() => {});
        emitExternalSpeechState({ phase: "barge_in", isSpeaking: false, amplitude: 0 });
        onDone?.({ engine: "expo_speech", aborted: true, synthMs: 0, playMs: 0 });
      },
      onError: (err) => {
        if (token !== currentToken || settled) return;
        const dur = audioStartedAt > 0 ? Date.now() - audioStartedAt : Date.now() - startedAt;
        console.warn(`[localTts] onError attempt=${attempt} voice=${voice || "default"} language=${language} start_ms=${startLatencyMs} actual_dur_ms=${dur} onBoundary=${sawBoundary} err=${formatErr(err)}`);
        retryOrFallback("on_error", err);
      },
    };
    if (voice) opts.voice = voice;
    try { Speech.speak(clean, opts); } catch (err) { retryOrFallback("speak_throw", err); }
  };

  runAttempt({ attempt: 1, voice: cfg.voiceId || undefined, language: primaryLang });
  return { ok: true, engine: "expo_speech", startMs: 0 };
};
