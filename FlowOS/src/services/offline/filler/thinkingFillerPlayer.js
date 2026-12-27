/**
 * Zero-perceived-lag offline thinking voice scheduler:
 * - 400ms fast-reply grace timer (instant tool_direct replies emit ZERO filler!)
 * - Optional single soft second cue if thinking stretches past 7.5s (never loops)
 * - Immediate hard cancel when real TTS starts, barge-in fires, or turn errors.
 * Pure timer/callback engine (100% unit-testable in Node).
 */
import { classifyFillerIntent, pickThinkingFiller } from "./thinkingFillerBank";

export const FILLER_GRACE_MS = 400;
export const FILLER_SECOND_DELAY_MS = 7500;

export const createThinkingFillerSession = ({
  query = "",
  language = "hinglish",
  graceMs = FILLER_GRACE_MS,
  secondDelayMs = FILLER_SECOND_DELAY_MS,
  onPlayCue = null,
  onStopCue = null,
} = {}) => {
  let cancelled = false;
  let playedCount = 0;
  let timer1 = null;
  let timer2 = null;
  const intent = classifyFillerIntent(query);

  const clearTimers = () => {
    if (timer1) { clearTimeout(timer1); timer1 = null; }
    if (timer2) { clearTimeout(timer2); timer2 = null; }
  };

  const fireCue = (isSecondCue = false) => {
    if (cancelled) return;
    if (isSecondCue && playedCount >= 2) return;
    playedCount += 1;
    const phrase = pickThinkingFiller({ intent, language, isSecondCue });
    if (typeof onPlayCue === "function") {
      try { onPlayCue(phrase, { intent, isSecondCue, playedCount }); } catch { /* non-fatal */ }
    }
  };

  timer1 = setTimeout(() => {
    fireCue(false);
    timer2 = setTimeout(() => fireCue(true), Math.max(2000, secondDelayMs - graceMs));
  }, Math.max(50, graceMs));

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    clearTimers();
    if (playedCount > 0 && typeof onStopCue === "function") {
      try { onStopCue(); } catch { /* non-fatal */ }
    }
  };

  return {
    intent,
    cancel,
    getPlayedCount: () => playedCount,
    isCancelled: () => cancelled,
  };
};
