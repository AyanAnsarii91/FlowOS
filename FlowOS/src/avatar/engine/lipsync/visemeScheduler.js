/**
 * Pure JS Text-to-Viseme Scheduler for English, Hinglish (Romanized Hindi),
 * and Devanagari Hindi replies. Computes exact timed mouth keyframes,
 * punctuation pauses, head-tilt/energy cues, and total playback duration.
 */

const VOWEL_CAPS = { a: 0.72, i: 0.45, u: 0.42, e: 0.52, o: 0.58 };
const TRAILING_BUFFER_MS = 400;

const DEVANAGARI_VOWELS = {
  "अ": "a", "आ": "a", "ा": "a",
  "इ": "i", "ई": "i", "ि": "i", "ी": "i",
  "उ": "u", "ऊ": "u", "ु": "u", "ू": "u",
  "ए": "e", "ऐ": "e", "े": "e", "ै": "e",
  "ओ": "o", "औ": "o", "ो": "o", "ौ": "o",
};
const DEVANAGARI_BILABIALS = new Set(["म", "ब", "प", "फ", "भ"]);

const pushFrame = (timeline, t, v, w, cue = null) => {
  const frame = { t: Math.round(t), v, w: Number(w.toFixed(3)) };
  if (cue) frame.cue = cue;
  timeline.push(frame);
};

/**
 * Builds a timed viseme sequence ({ t, v, w, cue? }[]) and accurate durationMs.
 */
export const buildVisemeTimeline = (text = "") => {
  const input = String(text || "").trim();
  const timeline = [];
  if (!input) {
    return { timeline: [], durationMs: 0, cues: { hasQuestion: false, energy: 1.0 } };
  }

  const hasQuestion = input.includes("?");
  const hasExclamation = input.includes("!");
  const energy = hasExclamation ? 1.2 : 1.0;

  let t = 0;
  let i = 0;
  const lower = input.toLowerCase();

  while (i < lower.length) {
    const ch = lower[i];
    const next = lower[i + 1] || "";
    const pair = ch + next;

    // Whitespace between words
    if (/\s/.test(ch)) {
      pushFrame(timeline, t, "a", 0);
      t += 65;
      i += 1;
      continue;
    }

    // Punctuation pauses & prosody cues
    if (ch === "," || ch === ";") {
      pushFrame(timeline, t, "a", 0);
      t += 180;
      i += 1;
      continue;
    }
    if (ch === "." || ch === "।") {
      pushFrame(timeline, t, "a", 0);
      t += 320;
      i += 1;
      continue;
    }
    if (ch === "!") {
      pushFrame(timeline, t, "a", 0, "boost");
      t += 320;
      i += 1;
      continue;
    }
    if (ch === "?") {
      pushFrame(timeline, t, "a", 0, "tilt");
      t += 260;
      i += 1;
      continue;
    }

    // Devanagari vowels & bilabials
    if (DEVANAGARI_VOWELS[ch]) {
      const v = DEVANAGARI_VOWELS[ch];
      pushFrame(timeline, t, v, VOWEL_CAPS[v] * 0.92);
      t += 115;
      i += 1;
      continue;
    }
    if (DEVANAGARI_BILABIALS.has(ch)) {
      pushFrame(timeline, t, "a", 0);
      t += 55;
      i += 1;
      continue;
    }

    // Latin/Hinglish digraphs
    if (pair === "aa" || pair === "ah") {
      pushFrame(timeline, t, "a", VOWEL_CAPS.a);
      t += 130;
      i += 2;
      continue;
    }
    if (pair === "ee" || pair === "ii") {
      pushFrame(timeline, t, "i", VOWEL_CAPS.i);
      t += 120;
      i += 2;
      continue;
    }
    if (pair === "oo" || pair === "uu") {
      pushFrame(timeline, t, "u", VOWEL_CAPS.u);
      t += 125;
      i += 2;
      continue;
    }
    if (pair === "ai" || pair === "ae") {
      pushFrame(timeline, t, "e", VOWEL_CAPS.e);
      t += 120;
      i += 2;
      continue;
    }
    if (pair === "ao" || pair === "au") {
      pushFrame(timeline, t, "o", VOWEL_CAPS.o);
      t += 125;
      i += 2;
      continue;
    }

    // Single Latin vowels
    if (ch === "a") {
      pushFrame(timeline, t, "a", VOWEL_CAPS.a * 0.9);
      t += 95;
    } else if (ch === "i" || ch === "y") {
      pushFrame(timeline, t, "i", VOWEL_CAPS.i * 0.92);
      t += 85;
    } else if (ch === "u" || ch === "w") {
      pushFrame(timeline, t, "u", VOWEL_CAPS.u * 0.92);
      t += 90;
    } else if (ch === "e") {
      pushFrame(timeline, t, "e", VOWEL_CAPS.e * 0.92);
      t += 90;
    } else if (ch === "o") {
      pushFrame(timeline, t, "o", VOWEL_CAPS.o * 0.94);
      t += 95;
    } else if (ch === "m" || ch === "b" || ch === "p") {
      // Bilabial closure (~55ms)
      pushFrame(timeline, t, "a", 0);
      t += 55;
    } else if (/[a-z\u0900-\u097F]/.test(ch)) {
      // Other spoken consonants advance speech timing subtly
      t += 48;
    } else {
      t += 20;
    }
    i += 1;
  }

  // Always close cleanly at the end of the reply
  pushFrame(timeline, t, "a", 0);
  const durationMs = Math.max(1200, Math.min(18000, Math.round(t + TRAILING_BUFFER_MS)));

  return { timeline, durationMs, cues: { hasQuestion, energy } };
};

const GREETING_RE = /\b(hey|hi|hello|good\s*(morning|afternoon|evening)|namaste)\b|नमस्ते/i;
const CONFIRM_RE = /\b(done|set\s*kar\s*diya|laga\s*diya|alarm\s*set|opened|opening)\b|खोल\s*रहा|लगा\s*दिया|हो\s*गया/i;
const ACTION_CONFIRM_TYPES = new Set(["SET_ALARM", "PLAY_YOUTUBE", "OPEN_APP", "PLAYSTORE_INSTALL", "INSTAGRAM_REELS"]);

/**
 * Infers the best context-aware gesture and emotion from reply text, action, and backend emotion tag.
 */
export const inferGestureAndEmotion = ({ text = "", action = null, emotion = "neutral", avatarAction = "none" } = {}) => {
  const cleanText = String(text || "").trim();
  const actionType = String(action || "").trim().toUpperCase();
  const baseEmotion = String(emotion || "neutral").trim().toLowerCase();
  const emote = String(avatarAction || "none").trim().toLowerCase();

  if (emote && emote !== "none") {
    return { gesture: emote, emotion: baseEmotion !== "neutral" ? baseEmotion : emote === "laugh" ? "happy" : "neutral" };
  }
  if (GREETING_RE.test(cleanText)) {
    return { gesture: "wave", emotion: baseEmotion !== "neutral" ? baseEmotion : "happy" };
  }
  if (ACTION_CONFIRM_TYPES.has(actionType) || CONFIRM_RE.test(cleanText)) {
    return { gesture: "nod", emotion: baseEmotion !== "neutral" ? baseEmotion : "focused" };
  }
  if (cleanText.includes("?")) {
    return { gesture: "tilt", emotion: baseEmotion !== "neutral" ? baseEmotion : "curious" };
  }
  return { gesture: "explain", emotion: baseEmotion || "neutral" };
};
