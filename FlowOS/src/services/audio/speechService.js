import * as Speech from "expo-speech";
import { createAudioPlayer } from "expo-audio";
import { EncodingType, File, Paths } from "expo-file-system";

const DEFAULT_LANGUAGE = "hi-IN";
const DEFAULT_RATE = 0.96;
const DEFAULT_PITCH = 1.0;
const TEMP_REPLY_FILE = "flowos-reply.mp3";

let cachedVoiceId = null;
let voicesResolved = false;
let activePlayer = null;
let activeSub = null;
let activeTempFile = null;
const speechListeners = new Set();

/**
 * Subscribe to lightweight real-time speech state events ({ isSpeaking, amplitude }).
 */
export const subscribeSpeechState = (listener) => {
  speechListeners.add(listener);
  return () => speechListeners.delete(listener);
};

const emitSpeechState = (state) => {
  speechListeners.forEach((cb) => {
    try { cb(state); } catch { /* ignore listener errors */ }
  });
};

/**
 * Allows external playback paths (e.g., native FlowVoiceService replies)
 * to drive avatar lip-sync without breaking expo-audio / expo-speech playback.
 */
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
  try {
    activeSub?.remove?.();
  } catch {
    // ignore
  }
  activeSub = null;

  try {
    activePlayer?.pause?.();
    activePlayer?.remove?.();
  } catch {
    // ignore
  }
  activePlayer = null;

  try {
    if (activeTempFile?.exists) activeTempFile.delete();
  } catch {
    // ignore
  }
  activeTempFile = null;
};

/**
 * Stops any active neural MP3 playback or expo-speech utterance cleanly.
 */
export const stopSpeaking = async () => {
  cleanupPlayer();
  emitSpeechState({ isSpeaking: false, amplitude: 0 });
  try {
    await Speech.stop();
  } catch (error) {
    console.warn("[speechService] stopSpeaking warning:", error?.message);
  }
};

const playNeuralBase64 = async (audioBase64, { onStart, onDone }) => {
  const tempFile = new File(Paths.cache, TEMP_REPLY_FILE);
  if (tempFile.exists) tempFile.delete();
  tempFile.create({ overwrite: true });
  tempFile.write(audioBase64, { encoding: EncodingType.Base64 });
  activeTempFile = tempFile;

  const player = createAudioPlayer({ uri: tempFile.uri });
  activePlayer = player;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cleanupPlayer();
    emitSpeechState({ isSpeaking: false, amplitude: 0 });
    onDone?.();
  };

  activeSub = player.addListener("playbackStatusUpdate", (status) => {
    if (status?.didJustFinish) {
      finish();
    }
  });

  emitSpeechState({ isSpeaking: true, amplitude: 0.75 });
  onStart?.();
  player.play();
};

const playExpoSpeechFallback = async (text, { onStart, onDone, onError, rate, pitch }) => {
  const voice = await ensureVoiceLoaded();
  const options = {
    language: DEFAULT_LANGUAGE,
    rate,
    pitch,
    onStart: () => { emitSpeechState({ isSpeaking: true, amplitude: 0.7 }); onStart?.(); },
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

/**
 * Plays studio-quality neural MP3 (audioBase64) via expo-audio when provided,
 * falling back seamlessly to cached hi-IN expo-speech if unavailable or failing.
 */
export const speakReply = async (
  text,
  { audioBase64 = null, onStart, onDone, onError, rate = DEFAULT_RATE, pitch = DEFAULT_PITCH } = {}
) => {
  const cleaned = String(text || "").trim();
  if (!cleaned && !audioBase64) {
    onDone?.();
    return;
  }

  await stopSpeaking();

  if (audioBase64) {
    try {
      await playNeuralBase64(audioBase64, { onStart, onDone });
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
