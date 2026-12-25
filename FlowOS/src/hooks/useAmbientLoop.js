import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useSessionStore } from "../store/useSessionStore";
import { useAuthStore } from "../store/useAuthStore";
import { API_BASE_URL } from "../services/ai/apiClient";
import { executeDeviceAction } from "../services/actions/actionExecutor";
import {
  addVoiceListener,
  isNativeVoiceAvailable,
  startVoiceService,
  stopVoiceService,
} from "../services/native/voiceService";
import {
  disableSessionMicRouting,
  enableSessionMicRouting,
  getRecorderMeteringDb,
  startChunkRecording,
  stopChunkRecording,
} from "../services/audio/audioService";
import { emitExternalSpeechState } from "../services/audio/speechService";
import { buildVisemeTimeline, inferGestureAndEmotion } from "../avatar/engine/visemeScheduler";

const POLL_MS = 100;
const SPEECH_ONSET_DB = -34;
const SILENCE_DB = -38;
const SILENCE_ENDPOINT_MS = 550;
const MIN_SPEECH_MS = 400;
const MIN_PEAK_DB = -24;
const MAX_CHUNK_MS = 8000;
const IDLE_RECYCLE_MS = 10000;
const POST_TTS_GUARD_MS = 300;

/**
 * Unified ambient voice loop:
 * - On native EAS dev builds with FlowVoiceService: runs Kotlin foreground PCM + WebSocket service.
 * - Otherwise (Expo Go / older builds): runs the Smart VAD expo-audio chunk loop as fallback.
 */
export const useAmbientLoop = ({
  isActive,
  isAwake = false,
  isSpeaking,
  isThinking,
  recorder,
  onChunkReady,
  setRecordingState,
  setError,
}) => {
  const pollRef = useRef(null);
  const tailTimerRef = useRef(null);
  const runningRef = useRef(false);
  const wasSpeakingRef = useRef(false);
  const onChunkRef = useRef(onChunkReady);
  const isAwakeRef = useRef(isAwake);
  const appStateRef = useRef(AppState.currentState);
  const peakDbRef = useRef(-Infinity);
  const isRecordingRef = useRef(false);
  onChunkRef.current = onChunkReady;
  isAwakeRef.current = isAwake;

  const useNative = isNativeVoiceAvailable();

  // Monitor AppState + 3s heartbeat while active
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      console.log(`[ambient] AppState: ${prev} → ${nextState} | active=${isActive} | native=${useNative}`);
    });
    if (!isActive || useNative) return () => sub.remove();

    const heartbeat = setInterval(() => {
      const db = getRecorderMeteringDb(null);
      const dbLabel = typeof db === "number" && Number.isFinite(db) ? `${db.toFixed(1)}dB` : "n/a";
      const peakLabel = Number.isFinite(peakDbRef.current) ? `${peakDbRef.current.toFixed(1)}dB` : "n/a";
      console.log(`[ambient:heartbeat] appState=${appStateRef.current} | isRecording=${isRecordingRef.current} | db=${dbLabel} | peakDb=${peakLabel}`);
    }, 3000);
    return () => { sub.remove(); clearInterval(heartbeat); };
  }, [isActive, useNative]);

  // Native Foreground Service path (survives backgrounding & lock screen)
  useEffect(() => {
    if (!useNative || !isActive) return undefined;

    const token = useAuthStore.getState().token || "";
    const durationSec = useSessionStore.getState().sessionDuration || 1800;
    let replySpeakTimer = null;
    let pendingReplyMeta = null;
    let nativePlaybackEventsSeen = false;

    const stopNativeSpeaking = () => {
      if (replySpeakTimer) {
        clearTimeout(replySpeakTimer);
        replySpeakTimer = null;
      }
      pendingReplyMeta = null;
      const activeNow = useSessionStore.getState().isActive;
      useSessionStore.setState({ isSpeaking: false, orbState: activeNow ? "listening" : "idle" });
      emitExternalSpeechState({ isSpeaking: false, amplitude: 0 });
    };

    const startNativeSpeaking = (meta, overrideDurationMs = 0) => {
      if (replySpeakTimer) clearTimeout(replySpeakTimer);
      const { timeline, durationMs, cues } = buildVisemeTimeline(meta?.text || "");
      const { gesture, emotion } = inferGestureAndEmotion({
        text: meta?.text || "",
        action: meta?.action || null,
        emotion: meta?.emotion || "neutral",
        avatarAction: meta?.avatarAction || "none",
      });
      const finalMs = overrideDurationMs > 0 ? overrideDurationMs + 300 : durationMs;
      useSessionStore.setState({ isSpeaking: true, orbState: "speaking" });
      emitExternalSpeechState({
        isSpeaking: true,
        amplitude: 0.55,
        timeline,
        cues,
        gesture,
        emotion,
        durationMs: finalMs,
      });
      replySpeakTimer = setTimeout(() => {
        replySpeakTimer = null;
        stopNativeSpeaking();
      }, finalMs);
    };

    enableSessionMicRouting();
    startVoiceService({ serverUrl: API_BASE_URL, token, sessionDurationMs: durationSec * 1000 });
    setRecordingState(true);

    const subs = [
      addVoiceListener("onTranscript", (e) => {
        console.log("[FlowVoice] transcript:", e?.text, e?.isReply ? "(reply)" : "");
        if (e?.isReply && e?.text) {
          pendingReplyMeta = {
            text: e.text,
            action: e?.action || null,
            emotion: e?.emotion || "neutral",
            avatarAction: e?.avatarAction || "none",
          };
          // Fallback for older native builds that don't emit onPlaybackStart yet
          if (!nativePlaybackEventsSeen) {
            if (replySpeakTimer) clearTimeout(replySpeakTimer);
            replySpeakTimer = setTimeout(() => {
              if (!nativePlaybackEventsSeen && pendingReplyMeta) {
                startNativeSpeaking(pendingReplyMeta, 0);
              }
            }, 220);
          }
        }
      }),
      addVoiceListener("onPlaybackStart", (e) => {
        nativePlaybackEventsSeen = true;
        const dur = Number(e?.durationMs) || 0;
        if (pendingReplyMeta) startNativeSpeaking(pendingReplyMeta, dur);
        else startNativeSpeaking({ text: "" }, dur);
      }),
      addVoiceListener("onPlaybackEnd", () => {
        stopNativeSpeaking();
      }),
      addVoiceListener("onPlaybackRms", (e) => {
        const rms = Number(e?.rms);
        if (Number.isFinite(rms) && useSessionStore.getState().isSpeaking) {
          emitExternalSpeechState({ isSpeaking: true, amplitude: Math.max(0.35, Math.min(0.85, rms * 1.4)) });
        }
      }),
      addVoiceListener("onBargeIn", () => {
        console.log("[FlowVoice] barge-in detected");
        stopNativeSpeaking();
      }),
      addVoiceListener("onServiceState", (e) => setRecordingState(Boolean(e?.running))),
      addVoiceListener("onAction", async (e) => {
        try {
          const payload = typeof e?.payload === "string" ? JSON.parse(e.payload) : e?.payload || {};
          await executeDeviceAction({ type: e?.type, payload });
        } catch (err) {
          console.warn("[FlowVoice] action dispatch error:", err?.message);
        }
      }),
    ];

    return () => {
      stopNativeSpeaking();
      subs.forEach((s) => s?.remove?.());
      stopVoiceService();
      disableSessionMicRouting();
      setRecordingState(false);
    };
  }, [useNative, isActive, setRecordingState]);

  // Fallback SCO management for JS expo-audio loop
  useEffect(() => {
    if (useNative || !isActive) return undefined;
    enableSessionMicRouting();
    return () => { disableSessionMicRouting(); };
  }, [useNative, isActive]);

  // Fallback JS Smart VAD loop (used when FlowVoiceService is unavailable)
  useEffect(() => {
    if (useNative) return undefined;
    let cancelled = false;

    const clearTimers = () => {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      if (tailTimerRef.current) { clearTimeout(tailTimerRef.current); tailTimerRef.current = null; }
    };

    const stopAndCleanup = async () => {
      clearTimers();
      if (runningRef.current) {
        runningRef.current = false;
        isRecordingRef.current = false;
        await stopChunkRecording(recorder);
        setRecordingState(false);
      }
    };

    const startVadCycle = async () => {
      if (cancelled || !isActive || isSpeaking || isThinking || runningRef.current) return;
      runningRef.current = true;
      const started = await startChunkRecording(recorder);
      if (!started.ok || cancelled) {
        runningRef.current = false;
        isRecordingRef.current = false;
        setRecordingState(false);
        if (!started.ok && !cancelled) {
          setError?.(started.error);
          setTimeout(() => { if (!cancelled && isActive) startVadCycle(); }, 600);
        }
        return;
      }

      isRecordingRef.current = true;
      peakDbRef.current = -Infinity;
      setRecordingState(true);

      const cycleStart = Date.now();
      let speechStartedAt = 0;
      let lastSpeechAt = 0;
      let peakDb = -Infinity;
      let finishing = false;

      const finishCycle = async (shouldUpload, reason) => {
        if (finishing) return;
        finishing = true;
        clearTimers();

        const { uri } = await stopChunkRecording(recorder);
        isRecordingRef.current = false;
        setRecordingState(false);
        runningRef.current = false;

        if (cancelled || useSessionStore.getState().isSpeaking) return;

        if (shouldUpload && uri) {
          if (Number.isFinite(peakDb) && peakDb < MIN_PEAK_DB) {
            console.log(`[ambient] skipped low-volume chunk (peak=${peakDb.toFixed(1)}dB)`);
          } else {
            console.log(`[ambient] chunk uploaded (${reason}) | appState=${appStateRef.current} | peak=${Number.isFinite(peakDb) ? peakDb.toFixed(1) : "n/a"}dB`);
            try { await onChunkRef.current?.(uri); } catch (e) { console.warn("[ambient] upload error:", e?.message); }
          }
        }
        if (isActive && !useSessionStore.getState().isSpeaking && !useSessionStore.getState().isThinking && !cancelled) {
          setTimeout(() => { if (!cancelled) startVadCycle(); }, 200);
        }
      };

      pollRef.current = setInterval(() => {
        if (cancelled || finishing) return;
        const now = Date.now();
        const elapsed = now - cycleStart;
        const db = getRecorderMeteringDb(recorder);
        if (typeof db !== "number" || !Number.isFinite(db)) {
          if (elapsed >= 4500) finishCycle(true, "no_metering_fallback");
          return;
        }
        if (db > peakDb) { peakDb = db; peakDbRef.current = db; }
        if (!speechStartedAt) {
          if (db >= SPEECH_ONSET_DB) { speechStartedAt = now; lastSpeechAt = now; }
          else if (elapsed >= IDLE_RECYCLE_MS) finishCycle(false, "no_speech_idle");
          return;
        }
        if (db >= SILENCE_DB) lastSpeechAt = now;
        if (now - lastSpeechAt >= SILENCE_ENDPOINT_MS) {
          finishCycle(now - speechStartedAt >= MIN_SPEECH_MS, "silence_endpoint");
        } else if (elapsed >= MAX_CHUNK_MS) {
          finishCycle(true, "max_cap_8s");
        }
      }, POLL_MS);
    };

    if (isActive && !isSpeaking && !isThinking) {
      if (wasSpeakingRef.current) {
        wasSpeakingRef.current = false;
        tailTimerRef.current = setTimeout(() => {
          if (!cancelled && !useSessionStore.getState().isSpeaking) startVadCycle();
        }, POST_TTS_GUARD_MS);
      } else {
        startVadCycle();
      }
    } else {
      if (isSpeaking) wasSpeakingRef.current = true;
      stopAndCleanup();
    }

    return () => { cancelled = true; stopAndCleanup(); };
  }, [useNative, isActive, isSpeaking, isThinking, recorder, setRecordingState, setError]);
};
