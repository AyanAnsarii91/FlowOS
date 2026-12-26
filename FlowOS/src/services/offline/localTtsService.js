import * as Speech from "expo-speech";
import { createAudioPlayer } from "expo-audio";
import { Linking, Platform } from "react-native";

import { buildAccurateVisemeTimeline } from "../../avatar/engine/visemeEngine";
import { inferGestureAndEmotion } from "../../avatar/engine/visemeScheduler";
import { emitExternalSpeechState } from "../audio/speechService";
import { abandonDuckFocus, requestDuckFocus } from "../native/voice/audioFocusService";
import { speakFallback as nativeSpeakFallback, stopFallback as nativeStopFallback } from "../native/voice/voiceService";
import { getLocalConfigSync } from "./offlineModeStore";
import { splitHinglishSegments } from "./hinglishScriptRouter";
import { getInstalledModelPath } from "./localVoiceModelManager";
import { isSherpaAvailable, synthesizeNeuralToWav } from "./sherpaVoiceEngine";

const SILENT_SKIP_MS = 200;

let cachedVoices = null;
let speakingNow = false;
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
  currentToken += 1;
  speakingNow = false;
  cleanupWavPlayer();
  emitExternalSpeechState(
    isBargeIn ? { phase: "barge_in", isSpeaking: false, amplitude: 0 } : { isSpeaking: false, amplitude: 0 }
  );
  try { await Speech.stop(); } catch { /* safe ignore */ }
  try { await nativeStopFallback(); } catch { /* safe ignore */ }
  try { await abandonDuckFocus(); } catch { /* safe ignore */ }
};

export const isLocalTtsSpeaking = () => speakingNow;

const normalizeFallbackLang = (rawLang) => (String(rawLang || "").toLowerCase().startsWith("hi") ? "hi-IN" : "en-IN");
const formatErr = (err) => (!err ? "none" : typeof err === "string" ? err : err?.message || JSON.stringify(err));

const playWavSegment = (wavUri, { text, durationMs, envelope, emotion, token }) =>
  new Promise((resolve) => {
    if (token !== currentToken) { resolve({ ok: false, playMs: 0 }); return; }
    const playStart = Date.now();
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
      let lastAnchor = 0;

      const finish = (ok) => {
        if (done) return;
        done = true;
        cleanupWavPlayer();
        emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
        resolve({ ok, playMs: Date.now() - playStart });
      };

      activeWavSub = player.addListener("playbackStatusUpdate", (status) => {
        if (token !== currentToken) { finish(false); return; }
        const posMs = typeof status?.currentTime === "number" ? Math.max(0, Math.round(status.currentTime * 1000)) : 0;
        if (status?.playing && !started) {
          started = true;
          emitExternalSpeechState({ isSpeaking: true, positionMs: posMs, ...prep });
          lastAnchor = Date.now();
        } else if (started && status?.playing && Date.now() - lastAnchor >= 160) {
          lastAnchor = Date.now();
          emitExternalSpeechState({ phase: "anchor", positionMs: posMs });
        }
        if (status?.didJustFinish) finish(true);
      });

      setTimeout(() => { if (!started && !done) { started = true; emitExternalSpeechState({ isSpeaking: true, positionMs: 0, ...prep }); } }, 180);
      setTimeout(() => { if (!done) finish(true); }, Math.max(1500, durationMs + 1500));
      player.play();
    } catch {
      resolve({ ok: false, playMs: Date.now() - playStart });
    }
  });

const trySherpaNeuralSpeech = async (clean, localCfg, emotion, token) => {
  if (!isSherpaAvailable()) return { used: false };
  const vm = localCfg.voiceModels || {};
  const hiPath = await getInstalledModelPath(vm.hindiVoiceId || "hi_IN-rohan-medium");
  const enPath = await getInstalledModelPath(vm.englishVoiceId || "en_US-ryan-medium");
  if (!hiPath && !enPath) return { used: false };

  const segments = splitHinglishSegments(clean, hiPath ? "hi" : "en");
  if (!segments.length) return { used: false };

  const speed = Math.max(0.6, Math.min(1.6, Number(localCfg.tts?.rate) || 1.0));
  let totalSynthMs = 0;
  let totalPlayMs = 0;
  speakingNow = true;
  requestDuckFocus().catch(() => {});

  for (let i = 0; i < segments.length; i += 1) {
    if (token !== currentToken) break;
    const seg = segments[i];
    const targetId = seg.lang === "hi"
      ? (hiPath ? vm.hindiVoiceId : vm.englishVoiceId)
      : (enPath ? vm.englishVoiceId : vm.hindiVoiceId);
    const synth = await synthesizeNeuralToWav(seg.text, targetId, { speed, outName: `flowos-sherpa-${i}.wav` });
    if (!synth.ok || token !== currentToken) {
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
    });
    totalPlayMs += played.playMs || 0;
  }

  speakingNow = false;
  abandonDuckFocus().catch(() => {});
  console.log(`[localTts:sherpa] done segments=${segments.length} synth_ms=${totalSynthMs} play_ms=${totalPlayMs} cloud_calls=0`);
  return { used: true, ok: true, synthMs: totalSynthMs, playMs: totalPlayMs, segments: segments.length };
};

/**
 * Offline TTS priority chain (isolated from online cloud mode):
 * 1. Downloaded sherpa-onnx Piper VITS neural voices (Hindi + English paired, real PCM lip-sync)
 * 2. expo-speech (with silent-skip retry + full diagnostics)
 * 3. FlowTtsFallbackModule.speakFallback() (offline mode ONLY)
 */
export const speakLocalOffline = async (text, { emotion = "neutral", onStart, onDone, onError } = {}) => {
  const clean = String(text || "").trim();
  if (!clean) { onDone?.(); return { ok: false, reason: "empty_text", startMs: 0 }; }

  await stopLocalSpeech(false);
  const token = currentToken;
  const localCfg = getLocalConfigSync();
  const cfg = localCfg.tts || {};

  // Priority 1: sherpa-onnx neural HI/EN voices when installed
  const neural = await trySherpaNeuralSpeech(clean, localCfg, emotion, token);
  if (neural.used) {
    onStart?.(0);
    onDone?.();
    return { ok: true, engine: "sherpa_onnx", synthMs: neural.synthMs, playMs: neural.playMs, segments: neural.segments };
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
    setTimeout(() => {
      if (token !== currentToken) return;
      speakingNow = false;
      abandonDuckFocus().catch(() => {});
      emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
      onDone?.();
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
        onDone?.();
      },
      onStopped: () => {
        if (token !== currentToken || settled) return;
        settled = true; speakingNow = false;
        abandonDuckFocus().catch(() => {});
        emitExternalSpeechState({ phase: "barge_in", isSpeaking: false, amplitude: 0 });
        onDone?.();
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
