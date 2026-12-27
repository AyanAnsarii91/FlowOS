import { useEffect, useRef } from "react";

import { getRecorderMeteringDb } from "../../services/audio/audioService";
import { stopSpeaking } from "../../services/audio/speechService";
import { shouldTriggerBargeIn } from "../../services/offline/voice/pcmVadHelper";

const POLL_INTERVAL_MS = 220;

/**
 * Noise-resistant hands-free VAD barge-in monitor.
 * Requires sustained loud speech (> -16 dB and +22 dB above room floor for ~880ms)
 * so fans, claps, TV chatter, or speaker bleed never abort TTS mid-sentence.
 * Manual orb tap / Stop button remains instant (0ms).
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
      const check = shouldTriggerBargeIn({ db, hits: hitsRef.current });
      hitsRef.current = check.nextHits;
      if (check.trigger) {
        hitsRef.current = 0;
        console.log(`[bargeIn] Sustained user speech (${db.toFixed(1)} dB > ${check.thresholdDb.toFixed(1)} dB) — interrupting TTS.`);
        await stopSpeaking();
        bargeRef.current?.();
      }
    }, POLL_INTERVAL_MS);

    return () => {
      hitsRef.current = 0;
      clearInterval(timer);
    };
  }, [isActive, isSpeaking, recorder]);
};
