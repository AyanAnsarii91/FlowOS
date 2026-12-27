/**
 * Interactive voice confirmation waiter + narration deduplication bridge for VISUAL_TASK.
 * Pure JS state helpers (unit-testable in Node without RN dependencies).
 */

const APPROVE_RE = /\b(?:haan|ha|han|yes|yeah|yep|confirm|kar\s*do|daal\s*do|trash\s*kar\s*do|theek\s+hai|thik\s+hai|ok|okay|sure|proceed|aage\s+badho)\b/i;
const CANCEL_RE = /\b(?:nahi|nahin|no|nope|cancel|ruko|mat\s+karo|stop|bas|chhod\s*do|rehne\s*do|band\s*karo)\b/i;

const DEDUPE_WINDOW_MS = 2500;
let lastSpokenKey = "";
let lastSpokenAt = 0;

let pendingConfirm = null; // { resolve, timer }

/**
 * Classifies a short spoken reply into "approve" | "cancel" | "unknown".
 */
export const parseConfirmIntent = (transcript = "") => {
  const clean = String(transcript || "").trim().toLowerCase();
  if (!clean) return "unknown";
  if (CANCEL_RE.test(clean)) return "cancel";
  if (APPROVE_RE.test(clean)) return "approve";
  return "unknown";
};

/**
 * Suppresses identical narration lines emitted within DEDUPE_WINDOW_MS (prevents double TTS/logs).
 */
export const shouldSuppressDuplicateNarration = (text = "", nowMs = Date.now()) => {
  const key = String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!key) return true;
  if (key === lastSpokenKey && nowMs - lastSpokenAt < DEDUPE_WINDOW_MS) {
    return true;
  }
  lastSpokenKey = key;
  lastSpokenAt = nowMs;
  return false;
};

export const resetNarrationDedupe = () => {
  lastSpokenKey = "";
  lastSpokenAt = 0;
};

/**
 * Resolves any active confirmAction waiter when a new user transcript arrives.
 * Returns true if the transcript was consumed as a confirmation answer.
 */
export const resolvePendingVoiceConfirm = (transcript = "") => {
  if (!pendingConfirm) return false;
  const intent = parseConfirmIntent(transcript);
  if (intent === "unknown") return false;
  const { resolve, timer } = pendingConfirm;
  pendingConfirm = null;
  if (timer) clearTimeout(timer);
  resolve(intent === "approve");
  return true;
};

export const cancelPendingVoiceConfirm = () => {
  if (!pendingConfirm) return;
  const { resolve, timer } = pendingConfirm;
  pendingConfirm = null;
  if (timer) clearTimeout(timer);
  resolve(false);
};

export const isWaitingForVoiceConfirm = () => Boolean(pendingConfirm);

/**
 * Bounded interactive voice confirmation waiter (~9s default).
 * Speaks prompt once via onSpeak, waits for yes/no transcript, safely cancels on timeout.
 */
export const waitForVoiceConfirmation = async ({
  prompt = "",
  timeoutMs = 9000,
  onSpeak = null,
} = {}) => {
  cancelPendingVoiceConfirm();
  if (prompt && typeof onSpeak === "function") {
    try { await onSpeak(prompt); } catch { /* non-fatal */ }
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingConfirm && pendingConfirm.resolve === resolve) {
        pendingConfirm = null;
        if (typeof onSpeak === "function") {
          try { onSpeak("Confirmation nahi mila, cancel kar raha hoon."); } catch { /* non-fatal */ }
        }
        resolve(false);
      }
    }, Math.max(2000, Number(timeoutMs) || 9000));
    pendingConfirm = { resolve, timer };
  });
};
