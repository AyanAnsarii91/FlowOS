import { useEffect, useRef } from "react";

import { getRecorderMeteringDb } from "../../services/audio/audioService";
import { stopSpeaking } from "../../services/audio/speechService";

const POLL_INTERVAL_MS = 220;
const SPEECH_THRESHOLD_DB = -28;
const SUSTAINED_HITS_REQUIRED = 2; // ~440ms sustained speech to ignore taps/bleed

/**
 * Lightweight hands-free VAD barge-in monitor.
 * While FlowOS is speaking TTS, polls recorder metering and interrupts playback
 * immediately when sustained real user speech (> -28 dB) is detected.
 */
export const useVoiceBargeIn = ({
  isActive,
  isSpeaking,
  recorder,
  onBargeIn,
}) => {
  const hitsRef = useRef(0);
  const bargeRef = useRef(onBargeIn);
  bargeRef.current = onBargeIn;

  useEffect(() => {
    hitsRef.current = 0;
    if (!isActive || !isSpeaking) return undefined;

    const timer = setInterval(async () => {
      const db = getRecorderMeteringDb(recorder);
      if (typeof db !== "number") return;

      if (db > SPEECH_THRESHOLD_DB) {
        hitsRef.current += 1;
        if (hitsRef.current >= SUSTAINED_HITS_REQUIRED) {
          hitsRef.current = 0;
          console.log(`[bargeIn] User speech detected (${db.toFixed(1)} dB) — interrupting TTS.`);
          await stopSpeaking();
          bargeRef.current?.();
        }
      } else {
        hitsRef.current = 0;
      }
    }, POLL_INTERVAL_MS);

    return () => {
      hitsRef.current = 0;
      clearInterval(timer);
    };
  }, [isActive, isSpeaking, recorder]);
};
