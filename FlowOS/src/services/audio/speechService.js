import * as Speech from "expo-speech";
import { createAudioPlayer } from "expo-audio";
import { EncodingType, File, Paths } from "expo-file-system";
import { buildAccurateVisemeTimeline } from "../../avatar/engine/lipsync/visemeEngine";
import { inferGestureAndEmotion } from "../../avatar/engine/lipsync/visemeScheduler";

const DEFAULT_LANGUAGE = "hi-IN";
const DEFAULT_RATE = 0.96;
const DEFAULT_PITCH = 1.0;
const TEMP_REPLY_FILE = "flowos-reply.mp3";
const ANCHOR_INTERVAL_MS = 180;

let cachedVoiceId = null;
let voicesResolved = false;
let activePlayer = null;
let activeSub = null;
let activeTempFile = null;
let activeStartTimer = null;
const speechListeners = new Set();

export const subscribeSpeechState = (listener) => {
  speechListeners.add(listener);
  return () => speechListeners.delete(listener);
};

const emitSpeechState = (state) => {
  speechListeners.forEach((cb) => {
    try { cb(state); } catch { /* ignore listener errors */ }
  });
};

export const emitExternalSpeechState = (state) => {
  emitSpeechState(state);
};

const pickBestVoice = (voices = []) => {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const lower = (v) => String(v || "").toLowerCase();
  const googleHindi = voices.find(
    (v) =>
      lower(v.language).startsWith("hi-in") &&
      (lower(v.identifier).includes("google") || lower(v.name).includes("google"))
  );
  if (googleHindi) return googleHindi;
  const anyHindi = voices.find((v) => lower(v.language).startsWith("hi-in") || lower(v.language) === "hi");
  if (anyHindi) return anyHindi;
  return voices.find((v) => lower(v.language).startsWith("en-in")) || null;
};

const ensureVoiceLoaded = async () => {
  if (voicesResolved) return cachedVoiceId;
  voicesResolved = true;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    const chosen = pickBestVoice(voices);
    cachedVoiceId = chosen?.identifier || null;
    if (chosen) console.log(`[speechService] Fallback voice: ${chosen.name} (${chosen.language})`);
  } catch (error) {
    console.warn("[speechService] Failed to load voices:", error?.message);
    cachedVoiceId = null;
  }
  return cachedVoiceId;
};

const cleanupPlayer = () => {
  if (activeStartTimer) {
    clearTimeout(activeStartTimer);
    activeStartTimer = null;
  }
  try { activeSub?.remove?.(); } catch { /* ignore */ }
  activeSub = null;
  try { activePlayer?.pause?.(); activePlayer?.remove?.(); } catch { /* ignore */ }
  activePlayer = null;
  try { if (activeTempFile?.exists) activeTempFile.delete(); } catch { /* ignore */ }
  activeTempFile = null;
};

export const stopSpeaking = async (isBargeIn = false) => {
  cleanupPlayer();
  emitSpeechState(isBargeIn ? { phase: "barge_in", isSpeaking: false, amplitude: 0 } : { isSpeaking: false, amplitude: 0 });
  try { await Speech.stop(); } catch (error) { console.warn("[speechService] stopSpeaking warning:", error?.message); }
};

const buildPreparePayload = (text, audioBase64, lipSync) => {
  const cleanText = String(text || lipSync?.text || "").trim();
  const built = buildAccurateVisemeTimeline({
    text: cleanText,
    wordBoundaries: lipSync?.wordBoundaries || null,
    durationMs: Number(lipSync?.durationMs) || 0,
  });
  const inferred = inferGestureAndEmotion({
    text: cleanText,
    emotion: lipSync?.mood || "neutral",
  });
  return {
    phase: "prepare",
    timeline: built.timeline,
    durationMs: built.durationMs,
    source: built.source,
    mood: lipSync?.mood || inferred.emotion || "calm",
    energy: Number(lipSync?.energy) || 1.0,
    emotion: lipSync?.mood || inferred.emotion,
    gesture: inferred.gesture,
    audioBase64: audioBase64 || null,
  };
};

const playNeuralBase64 = async (text, audioBase64, { lipSync, onStart, onDone }) => {
  const prep = buildPreparePayload(text, audioBase64, lipSync);
  // 1. Prepare timeline + async Web Audio PCM envelope decode (NO mouth flapping yet!)
  emitSpeechState(prep);

  const tempFile = new File(Paths.cache, TEMP_REPLY_FILE);
  if (tempFile.exists) tempFile.delete();
  tempFile.create({ overwrite: true });
  tempFile.write(audioBase64, { encoding: EncodingType.Base64 });
  activeTempFile = tempFile;

  const player = createAudioPlayer({ uri: tempFile.uri });
  activePlayer = player;

  let started = false;
  let finished = false;
  let lastAnchorAt = 0;

  const emitRealStart = (positionMs = 0) => {
    if (started || finished) return;
    started = true;
    if (activeStartTimer) {
      clearTimeout(activeStartTimer);
      activeStartTimer = null;
    }
    emitSpeechState({
      isSpeaking: true,
      positionMs,
      timeline: prep.timeline,
      durationMs: prep.durationMs,
      source: prep.source,
      mood: prep.mood,
      energy: prep.energy,
      emotion: prep.emotion,
      gesture: prep.gesture,
    });
    onStart?.();
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cleanupPlayer();
    emitSpeechState({ isSpeaking: false, amplitude: 0 });
    onDone?.();
  };

  activeSub = player.addListener("playbackStatusUpdate", (status) => {
    if (finished) return;
    const posMs = typeof status?.currentTime === "number" && Number.isFinite(status.currentTime)
      ? Math.max(0, Math.round(status.currentTime * 1000))
      : 0;
    if (status?.playing && !started) {
      emitRealStart(posMs);
      lastAnchorAt = Date.now();
    } else if (started && status?.playing && Date.now() - lastAnchorAt >= ANCHOR_INTERVAL_MS) {
      lastAnchorAt = Date.now();
      emitSpeechState({ phase: "anchor", positionMs: posMs });
    }
    if (status?.didJustFinish) {
      finish();
    }
  });

  // Safety fallback if a platform omits the initial playing=true status event
  activeStartTimer = setTimeout(() => {
    emitRealStart(0);
  }, 220);

  player.play();
};

const playExpoSpeechFallback = async (text, { onStart, onDone, onError, rate, pitch }) => {
  const voice = await ensureVoiceLoaded();
  const prep = buildPreparePayload(text, null, null);
  emitSpeechState(prep);
  const options = {
    language: DEFAULT_LANGUAGE,
    rate,
    pitch,
    onStart: () => {
      emitSpeechState({ isSpeaking: true, positionMs: 0, timeline: prep.timeline, durationMs: prep.durationMs, source: prep.source, mood: prep.mood, energy: prep.energy, emotion: prep.emotion, gesture: prep.gesture });
      onStart?.();
    },
    onDone: () => { emitSpeechState({ isSpeaking: false, amplitude: 0 }); onDone?.(); },
    onStopped: () => { emitSpeechState({ isSpeaking: false, amplitude: 0 }); onDone?.(); },
    onError: (err) => {
      emitSpeechState({ isSpeaking: false, amplitude: 0 });
      console.warn("[speechService] Speech error:", err?.message || err);
      onError?.(err);
    },
  };
  if (voice) options.voice = voice;
  Speech.speak(text, options);
};

export const speakReply = async (
  text,
  { audioBase64 = null, lipSync = null, onStart, onDone, onError, rate = DEFAULT_RATE, pitch = DEFAULT_PITCH } = {}
) => {
  const cleaned = String(text || "").trim();
  if (!cleaned && !audioBase64) {
    onDone?.();
    return;
  }

  await stopSpeaking(false);

  if (audioBase64) {
    try {
      await playNeuralBase64(cleaned, audioBase64, { lipSync, onStart, onDone });
      return;
    } catch (error) {
      console.warn("[speechService] Neural MP3 playback failed, falling back to expo-speech:", error?.message);
      cleanupPlayer();
    }
  }

  try {
    await playExpoSpeechFallback(cleaned, { onStart, onDone, onError, rate, pitch });
  } catch (error) {
    console.warn("[speechService] Fallback Speech.speak failed:", error?.message);
    onError?.(error);
  }
};
