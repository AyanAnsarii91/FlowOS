import {
  AudioModule,
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from "expo-audio";
import { File } from "expo-file-system";
import { startBluetoothSco, stopBluetoothSco } from "../native/voice/bluetoothScoService";

/**
 * Primary speech-tuned recording config (16kHz mono, 28kbps AAC/M4A) with live metering.
 * ~70% smaller uploads for sub-1.5s voice latency.
 */
export const SPEECH_RECORDING_OPTIONS = {
  extension: ".m4a",
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 28000,
  isMeteringEnabled: true,
  android: { outputFormat: "mpeg4", audioEncoder: "aac" },
  ios: {
    outputFormat: "aac ",
    audioQuality: 64,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: "audio/webm", bitsPerSecond: 28000 },
};

const MIC_RELEASE_DELAY_MS = 200;
const SCO_SETTLE_DELAY_MS = 350;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Session-level mic routing & active recorder tracking (prevents SCO flapping)
let scoSessionActive = false;
let activeInputSource = "phone"; // "bluetooth" | "phone"
let audioSourceListener = null;

export const setAudioSourceListener = (cb) => {
  audioSourceListener = typeof cb === "function" ? cb : null;
};

const emitAudioSource = (next, reason) => {
  try { audioSourceListener?.(next, reason); } catch { /* safe ignore */ }
};
let activeRecorder = null;
let chunkStartedAt = 0;
let peakDb = -Infinity;
let sumDb = 0;
let sampleCount = 0;
let meteringTimer = null;

const resetChunkMetrics = () => {
  if (meteringTimer) { clearInterval(meteringTimer); meteringTimer = null; }
  chunkStartedAt = 0;
  peakDb = -Infinity;
  sumDb = 0;
  sampleCount = 0;
};

const formatDb = (val) => (Number.isFinite(val) ? `${val.toFixed(1)} dB` : "-Infinity");

const logFullError = (label, err) => {
  console.log("[AudioDiag]", label, "code=" + (err?.code || "none"), "msg=" + (err?.message || String(err)));
};

const isReleasedError = (err) =>
  err?.code === "ERR_USING_RELEASED_SHARED_OBJECT" ||
  /already released/i.test(String(err?.message || err));

const safeReleaseRecorder = async (recorder) => {
  if (!recorder) { await delay(MIC_RELEASE_DELAY_MS); return; }
  try {
    if (recorder.isRecording) await recorder.stop();
  } catch (err) {
    if (!isReleasedError(err)) { /* ignore cleanup errors */ }
  }
  try {
    recorder.release?.();
  } catch { /* ignore already-released shared object */ }
  await delay(MIC_RELEASE_DELAY_MS);
};

/**
 * Returns the currently active microphone input source ("bluetooth" | "phone").
 */
export const getActiveInputSource = () => activeInputSource;

/**
 * Activates Bluetooth SCO mic routing for the whole ambient session when earbuds are connected,
 * with a ~350ms settle delay. Falls back silently to the built-in phone mic otherwise.
 */
export const enableSessionMicRouting = async () => {
  try {
    const ok = await startBluetoothSco();
    if (ok) {
      await delay(SCO_SETTLE_DELAY_MS);
      scoSessionActive = true;
      activeInputSource = "bluetooth";
      console.log("[audio] input=bluetooth");
      emitAudioSource("buds", "sco_started");
      return "bluetooth";
    }
  } catch (err) {
    logFullError("enableSessionMicRouting error", err);
  }

  await stopBluetoothSco().catch(() => {});
  scoSessionActive = false;
  activeInputSource = "phone";
  console.log("[audio] input=phone");
  emitAudioSource("phone", "sco_fallback");
  return "phone";
};

/**
 * Releases Bluetooth SCO cleanly when the ambient session ends or disconnects.
 */
export const disableSessionMicRouting = async () => {
  scoSessionActive = false;
  activeInputSource = "phone";
  await stopBluetoothSco().catch(() => {});
  console.log("[audio] input=phone (session_ended)");
  emitAudioSource("phone", "session_ended");
};

/**
 * Checks or requests microphone recording permission with a clear error message if denied.
 */
export const requestMicPermission = async () => {
  try {
    const existing = await getRecordingPermissionsAsync();
    if (existing.granted) return { granted: true, status: existing.status, error: null };
    const result = await requestRecordingPermissionsAsync();
    if (!result.granted) {
      return { granted: false, status: result.status, error: "Microphone permission is required to start an ambient session." };
    }
    return { granted: true, status: result.status, error: null };
  } catch (error) {
    return { granted: false, status: "error", error: error?.message || "Failed to request microphone permission." };
  }
};

/**
 * Configures SDK 58 audio mode for Bluetooth earbuds routing (no earpiece) and media ducking.
 */
export const configureAudioMode = async ({ allowsRecording = true, duckOthers = true } = {}) => {
  const baseMode = {
    allowsRecording,
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    shouldRouteThroughEarpiece: false,
    interruptionMode: duckOthers ? "duckOthers" : "mixWithOthers",
  };
  try {
    // Enable native background recording on dev builds; safely downgrade if Expo Go rejects it
    await setAudioModeAsync({ ...baseMode, allowsBackgroundRecording: true });
    return { ok: true, error: null, backgroundRecording: true };
  } catch (err) {
    if (String(err?.code || "").includes("ERR_AUDIO_RECORDING_SERVICE") || /background/i.test(String(err?.message || ""))) {
      console.warn("[ambient] Background recording service unavailable; falling back to JS audio mode.");
      try {
        await setAudioModeAsync({ ...baseMode, allowsBackgroundRecording: false });
        return { ok: true, error: null, backgroundRecording: false };
      } catch (fallbackErr) {
        logFullError("setAudioModeAsync fallback error", fallbackErr);
        return { ok: false, error: fallbackErr?.message || "Unable to configure audio mode." };
      }
    }
    logFullError("setAudioModeAsync error", err);
    return { ok: false, error: err?.message || "Unable to configure audio mode." };
  }
};

/**
 * Safely reads live microphone amplitude in dB (returns null if unsupported).
 */
export const getRecorderMeteringDb = (recorder) => {
  try {
    const target = activeRecorder || recorder;
    const status = target?.getStatus?.();
    return typeof status?.metering === "number" ? status.metering : null;
  } catch {
    return null;
  }
};

/**
 * Prepares and starts recording safely using session-level SCO routing (or phone mic fallback).
 */
export const startChunkRecording = async () => {
  resetChunkMetrics();
  console.log(`[AudioDiag] starting recording @ ${new Date().toISOString()}`);

  try {
    if (activeRecorder) {
      await safeReleaseRecorder(activeRecorder);
      activeRecorder = null;
    } else {
      await delay(MIC_RELEASE_DELAY_MS);
    }

    await configureAudioMode({ allowsRecording: true });

    if (!scoSessionActive) {
      await enableSessionMicRouting();
    } else {
      console.log(`[audio] input=${activeInputSource}`);
    }

    // Always instantiate a fresh AudioRecorder to avoid "shared object already released" errors
    let targetRecorder = new AudioModule.AudioRecorder(SPEECH_RECORDING_OPTIONS);
    try {
      await targetRecorder.prepareToRecordAsync();
    } catch (primaryErr) {
      logFullError("prepareToRecordAsync (primary) rejected", primaryErr);
      await safeReleaseRecorder(targetRecorder);

      const perm = await getRecordingPermissionsAsync();
      if (!perm.granted) throw new Error("Microphone permission is not granted.");

      console.log("[AudioDiag] Retrying with fresh AudioRecorder (RecordingPresets.LOW_QUALITY)...");
      targetRecorder = new AudioModule.AudioRecorder({ ...RecordingPresets.LOW_QUALITY, isMeteringEnabled: true });
      await targetRecorder.prepareToRecordAsync();
    }

    activeRecorder = targetRecorder;
    targetRecorder.record();
    chunkStartedAt = Date.now();
    meteringTimer = setInterval(() => {
      const db = getRecorderMeteringDb(activeRecorder);
      if (typeof db === "number" && Number.isFinite(db)) {
        if (db > peakDb) peakDb = db;
        sumDb += db;
        sampleCount += 1;
      }
    }, 250);

    return { ok: true, error: null, inputSource: activeInputSource };
  } catch (error) {
    activeRecorder = null;
    if (!scoSessionActive) await stopBluetoothSco().catch(() => {});
    resetChunkMetrics();
    logFullError("recording start failed (after fallback)", error);
    return { ok: false, error: error?.message || "Failed to start microphone recording." };
  }
};

/**
 * Safely stops an active recording, logs peak/avg dB + file size once, and returns the URI.
 * Leaves SCO active when managed by an ongoing ambient session to avoid flapping.
 */
export const stopChunkRecording = async () => {
  const target = activeRecorder;
  activeRecorder = null;
  if (!target) {
    if (!scoSessionActive) await stopBluetoothSco().catch(() => {});
    return { ok: true, uri: null };
  }

  const durationMs = chunkStartedAt > 0 ? Date.now() - chunkStartedAt : 0;
  const finalPeak = peakDb;
  const finalAvg = sampleCount > 0 ? sumDb / sampleCount : -Infinity;
  resetChunkMetrics();

  try {
    await target.stop();
    if (!scoSessionActive) await stopBluetoothSco().catch(() => {});
    const uri = target.uri || null;
    let sizeBytes = null;

    if (uri) {
      try {
        const info = new File(uri);
        if (info.exists && typeof info.size === "number") sizeBytes = info.size;
      } catch { /* optional */ }
    }

    const sizeLabel = sizeBytes !== null ? `${sizeBytes} B (${(sizeBytes / 1024).toFixed(1)} KB)` : "unknown";
    console.log(
      `[AudioDiag] chunk finished | input=${activeInputSource} | duration=${durationMs}ms | peakDb=${formatDb(finalPeak)} | avgDb=${formatDb(finalAvg)} | size=${sizeLabel}`
    );
    try { target?.release?.(); } catch { /* ignore */ }
    return { ok: true, uri, durationMs, peakDb: finalPeak, avgDb: finalAvg, sizeBytes, inputSource: activeInputSource };
  } catch (error) {
    try { target?.release?.(); } catch { /* ignore */ }
    if (isReleasedError(error)) {
      return { ok: true, uri: null };
    }
    logFullError("stopChunkRecording error", error);
    return { ok: false, uri: null, error: error?.message };
  }
};
