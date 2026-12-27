/**
 * Deterministic app-level wake-word gate for Latin + Devanagari transcripts.
 * Pure JS (zero React/native imports) so both client offline loop & tests share it.
 */

export const DEFAULT_FOLLOWUP_MS = 7000;

// Detects multi-speaker Whisper dialogue dashes like "- No, dad is going to the house. - No, no."
const DIALOGUE_DASH_RE = /^(?:[-–—]\s+\S)|(?:\s+[-–—]\s+\S+.*){1,}/;
export const isDialogueSideTalk = (text = "") => {
  const s = String(text || "").trim();
  if (!s) return false;
  if (/^[-–—]\s+\S/.test(s)) return true;
  const dashHits = s.match(/\s+[-–—]\s+/g);
  return Boolean(dashHits && dashHits.length >= 1 && s.length >= 16);
};

const FILLER_PREFIX_RE = /^(?:ok(?:ay)?|uh+|um+|oh+|well|haan|acha|achha|sun(?:o)?|अरे|अच्छा|सुनो)\s+/i;

const SLEEP_RE = /^(?:standby|sleep|go to sleep|so ja|so jao|bye flow|bye|stop listening|quiet now|shant ho ja|band ho ja|सो जा|सो जाओ|बाय फ्लो)$/i;

// Multi-word strong wake phrases (Latin + scoped Whisper mishears + Devanagari)
const STRONG_WAKE_PATTERNS = [
  /^(?:hey|hi|hello|oye|ey)\s+(?:flow\s*os|flowos|flow|flo|floor)\b[,.!?\s]*/i,
  /^(?:high|i)\s+(?:flow|flo|floor)\b[,.!?\s]*/i,
  /^(?:flow\s*os|flowos|flo\s*os|low\s*os)\b[,.!?\s]*/i,
  /^(?:हे|हाय|हाई|हैलो|हेलो)\s*(?:फ्लो\s*ओ\s*एस|फ्लोओएस|फ्लो)(?:\s+|[,.:;!?।]+|$)/,
  /^(?:फ्लो\s*ओ\s*एस|फ्लोओएस)(?:\s+|[,.:;!?।]+|$)/,
];

// False-positive guard for standalone "flow" (never wake on idioms/compound nouns)
const STANDALONE_BLOCK_RE = /\b(?:cash\s+flow|work\s+flow|workflow|air\s+flow|airflow|water\s+flow|data\s+flow|traffic\s+flow|go\s+with\s+the\s+flow|in\s+the\s+flow|steady\s+flow|free\s+flow)\b/i;

export const normalizeWakeText = (raw = "") =>
  String(raw || "")
    .replace(/\uFFFD/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const stripLeadingFiller = (s) => {
  let out = s.trim();
  for (let i = 0; i < 2; i += 1) {
    const next = out.replace(FILLER_PREFIX_RE, "").trim();
    if (next === out) break;
    out = next;
  }
  return out;
};

const cleanCmd = (s) =>
  String(s || "")
    .replace(/^[,.\-–—:!?;।]+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Matches wake word at utterance start and extracts any inline trailing command.
 * Returns { matched, commandText, kind: "strong" | "standalone" | "none" }.
 */
const matchWakePhrase = (normalized, strictness = "standard") => {
  const withoutFiller = stripLeadingFiller(normalized);
  if (!withoutFiller) return { matched: false, commandText: "", kind: "none" };

  for (const re of STRONG_WAKE_PATTERNS) {
    const m = withoutFiller.match(re);
    if (m) {
      return {
        matched: true,
        commandText: cleanCmd(withoutFiller.slice(m[0].length)),
        kind: "strong",
      };
    }
  }

  // Standalone "flow" / "फ्लो" allowed ONLY in "standard" mode & at utterance start
  if (strictness !== "strict" && !STANDALONE_BLOCK_RE.test(normalized)) {
    const mSolo = withoutFiller.match(/^(?:flow|फ्लो)(?:\s+|[,.:;!?।]+|$)/i);
    if (mSolo) {
      return {
        matched: true,
        commandText: cleanCmd(withoutFiller.slice(mSolo[0].length)),
        kind: "standalone",
      };
    }
  }

  return { matched: false, commandText: "", kind: "none" };
};

/**
 * Evaluates a transcribed utterance against the current wake state.
 * Actions: "ignore" | "wake_only" | "wake_and_command" | "command" | "sleep"
 */
export const evaluateWakeGate = ({
  text = "",
  state = "AMBIENT_STANDBY",
  nowMs = Date.now(),
  speechStartMs = 0,
  followupUntilMs = 0,
  strictness = "standard",
  hasPendingConfirm = false,
  bypassWake = false,
  wakeGateEnabled = true,
} = {}) => {
  const normalized = normalizeWakeText(text);
  if (!normalized) {
    return { action: "ignore", commandText: "", nextState: state, reason: "empty" };
  }

  const lowerClean = normalized.toLowerCase().replace(/[.!?,।]+/g, " ").replace(/\s+/g, " ").trim();
  // Anchor follow-up check to speechStartMs (when user started speaking), NOT post-Whisper Date.now()
  const anchorMs = Number(speechStartMs) > 0 ? Number(speechStartMs) : Number(nowMs);
  const isAwakeWindow =
    state === "AWAKE_LISTENING" ||
    (state === "FOLLOWUP_WINDOW" && Number(followupUntilMs) > anchorMs);

  // Explicit sleep phrases always return cleanly to AMBIENT_STANDBY
  if (SLEEP_RE.test(lowerClean)) {
    return { action: "sleep", commandText: "", nextState: "AMBIENT_STANDBY", reason: "sleep_phrase" };
  }

  // Wake gate disabled OR explicit bypass (orb tap, shake, alert, pending confirm)
  if (!wakeGateEnabled || bypassWake || hasPendingConfirm) {
    return {
      action: "command",
      commandText: normalized,
      nextState: "AWAKE_LISTENING",
      reason: !wakeGateEnabled ? "gate_disabled" : hasPendingConfirm ? "pending_confirm" : "bypass",
    };
  }

  // Check explicit wake phrase first (works in both standby and follow-up!)
  const wake = matchWakePhrase(normalized, strictness);
  if (wake.matched) {
    if (wake.commandText.length >= 2) {
      return {
        action: "wake_and_command",
        commandText: wake.commandText,
        nextState: "AWAKE_LISTENING",
        reason: `wake_${wake.kind}_inline`,
      };
    }
    return {
      action: "wake_only",
      commandText: "",
      nextState: "AWAKE_LISTENING",
      reason: `wake_${wake.kind}_only`,
    };
  }

  // Inside active awake / follow-up window -> natural multi-turn without repeating wake word
  // Drop obvious multi-speaker dialogue side-talk (e.g. "- No, dad is going...") unless woken
  if (isAwakeWindow) {
    if (isDialogueSideTalk(normalized)) {
      return {
        action: "ignore",
        commandText: "",
        nextState: "AMBIENT_STANDBY",
        reason: "dialogue_side_talk",
      };
    }
    return {
      action: "command",
      commandText: normalized,
      nextState: "AWAKE_LISTENING",
      reason: "followup_window",
    };
  }

  // Otherwise ambient side-talk -> silent ignore (caller may pass to ambientMemoryBuffer)
  return {
    action: "ignore",
    commandText: "",
    nextState: "AMBIENT_STANDBY",
    reason: "no_wake_word",
  };
};
