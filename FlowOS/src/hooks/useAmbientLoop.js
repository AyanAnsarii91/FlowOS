import { useEffect, useRef } from "react";
import { useSessionStore } from "../store/useSessionStore";

import {
  disableSessionMicRouting,
  enableSessionMicRouting,
  getRecorderMeteringDb,
  startChunkRecording,
  stopChunkRecording,
} from "../services/audio/audioService";

const POLL_MS = 100;
const SPEECH_ONSET_DB = -34; // Ignore low background noise
const SILENCE_DB = -38; // Below this after onset counts as silence
const SILENCE_ENDPOINT_MS = 550; // Stop & send after ~550ms continuous silence
const MIN_SPEECH_MS = 400; // Ignore tiny pops/clicks
const MAX_CHUNK_MS = 8000; // Safety max cap
const IDLE_RECYCLE_MS = 10000; // Recycle silently if no speech detected (no API call)
const POST_TTS_GUARD_MS = 300; // Tail guard after TTS ends so speaker echo isn't captured

/**
 * Smart VAD / silence-endpointing voice loop.
 * Starts recording, detects speech onset via live metering, stops & uploads
 * ~550ms after speech ends, and skips backend calls completely during silence.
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
  onChunkRef.current = onChunkReady;
  isAwakeRef.current = isAwake;

  // Keep Bluetooth SCO active across ambient cycles (avoid flapping on 10s idle recycles)
  useEffect(() => {
    if (!isActive) return undefined;
    enableSessionMicRouting();
    return () => {
      disableSessionMicRouting();
    };
  }, [isActive]);

  useEffect(() => {
    let cancelled = false;

    const clearPoll = () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      if (tailTimerRef.current) {
        clearTimeout(tailTimerRef.current);
        tailTimerRef.current = null;
      }
    };

    const stopAndCleanup = async () => {
      clearPoll();
      if (runningRef.current) {
        runningRef.current = false;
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
        setRecordingState(false);
        if (!started.ok && !cancelled) setError?.(started.error);
        return;
      }

      setRecordingState(true);

      const cycleStart = Date.now();
      let speechStartedAt = 0;
      let lastSpeechAt = 0;
      let peakDb = -Infinity;
      let finishing = false;

      const finishCycle = async (shouldUpload, reason) => {
        if (finishing) return;
        finishing = true;
        clearPoll();

        const { uri } = await stopChunkRecording(recorder);
        setRecordingState(false);
        runningRef.current = false;

        if (cancelled) return;

        // Drop chunk if TTS started during capture so FlowOS never uploads its own voice/echo
        if (useSessionStore.getState().isSpeaking) {
          console.log("[VAD] skipped (tts_echo_guard)");
          return;
        }

        if (shouldUpload && uri) {
          console.log(`[VAD] upload (${reason}) | peak=${Number.isFinite(peakDb) ? peakDb.toFixed(1) : "n/a"}dB`);
          await onChunkRef.current?.(uri);
        } else {
          console.log(`[VAD] skipped (${reason})`);
          if (isActive && !isSpeaking && !isThinking && !cancelled) {
            setTimeout(() => { if (!cancelled) startVadCycle(); }, 150);
          }
        }
      };

      pollRef.current = setInterval(() => {
        if (cancelled || finishing) return;

        const now = Date.now();
        const elapsed = now - cycleStart;
        const db = getRecorderMeteringDb(recorder);

        // If metering unavailable, fall back cleanly to capped 4.5s upload
        if (typeof db !== "number" || !Number.isFinite(db)) {
          if (elapsed >= 4500) finishCycle(true, "no_metering_fallback");
          return;
        }

        if (db > peakDb) peakDb = db;

        if (!speechStartedAt) {
          if (db >= SPEECH_ONSET_DB) {
            speechStartedAt = now;
            lastSpeechAt = now;
          } else if (elapsed >= IDLE_RECYCLE_MS) {
            finishCycle(false, "no_speech_idle");
          }
          return;
        }

        // Speech has started — track silence endpointing
        if (db >= SILENCE_DB) {
          lastSpeechAt = now;
        }

        const speechDuration = now - speechStartedAt;
        const silenceDuration = now - lastSpeechAt;

        if (silenceDuration >= SILENCE_ENDPOINT_MS) {
          if (speechDuration >= MIN_SPEECH_MS) {
            finishCycle(true, `endpoint_${silenceDuration}ms_silence`);
          } else {
            finishCycle(false, "too_short_pop");
          }
        } else if (elapsed >= MAX_CHUNK_MS) {
          finishCycle(true, "max_cap_8s");
        }
      }, POLL_MS);
    };

    if (isActive && !isSpeaking && !isThinking) {
      if (wasSpeakingRef.current) {
        wasSpeakingRef.current = false;
        tailTimerRef.current = setTimeout(() => {
          if (!cancelled && !useSessionStore.getState().isSpeaking) {
            startVadCycle();
          }
        }, POST_TTS_GUARD_MS);
      } else {
        startVadCycle();
      }
    } else {
      if (isSpeaking) wasSpeakingRef.current = true;
      stopAndCleanup();
    }

    return () => {
      cancelled = true;
      stopAndCleanup();
    };
  }, [isActive, isSpeaking, isThinking, recorder, setRecordingState, setError]);
};
