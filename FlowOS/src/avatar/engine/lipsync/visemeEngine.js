/**
 * Pure-JS Bilingual (English + Roman Hinglish + Devanagari) Phoneme-to-Viseme Engine.
 * Uses exact Edge TTS WordBoundary timings when available (with proportional fallback),
 * digraph/consonant co-articulation, crisp bilabial m/b/p closures, labiodental f/v shaping,
 * punctuation micro-pauses, and 32ms anticipation lead.
 */
import { AVATAR_CONFIG } from "../scene/avatarConfig";

const MOUTH_CAPS = AVATAR_CONFIG.mouthCaps;
const ANTICIPATION_MS = AVATAR_CONFIG.anticipationMs;

const DEVANAGARI_VOWELS = {
  "अ": "aa", "आ": "aa", "ा": "aa",
  "इ": "ih", "ई": "ih", "ि": "ih", "ी": "ih",
  "उ": "ou", "ऊ": "ou", "ु": "ou", "ू": "ou",
  "ए": "ee", "ऐ": "ee", "े": "ee", "ै": "ee",
  "ओ": "oh", "औ": "oh", "ो": "oh", "ौ": "oh",
};
const DEVANAGARI_BILABIALS = new Set(["म", "ब", "प", "फ", "भ"]);
const BILABIALS = new Set(["m", "b", "p"]);
const LABIODENTALS = new Set(["f", "v"]);
const ALVEOLARS = new Set(["t", "d", "n", "l", "s", "r", "z"]);

const tokenizeWord = (word) => {
  const lower = String(word || "").toLowerCase();
  const phonemes = [];
  let i = 0;

  while (i < lower.length) {
    const ch = lower[i];
    const pair = ch + (lower[i + 1] || "");

    if (DEVANAGARI_VOWELS[ch]) {
      const v = DEVANAGARI_VOWELS[ch];
      phonemes.push({ v, w: MOUTH_CAPS[v] * 0.94, dur: 1.55 });
      i += 1;
      continue;
    }
    if (DEVANAGARI_BILABIALS.has(ch)) {
      phonemes.push({ v: "aa", w: 0, dur: 0.72, closed: true });
      i += 1;
      continue;
    }

    // Vowel & Hinglish digraphs
    if (pair === "aa" || pair === "ah") {
      phonemes.push({ v: "aa", w: MOUTH_CAPS.aa, dur: 1.8 });
      i += 2;
      continue;
    }
    if (pair === "ee" || pair === "ii") {
      phonemes.push({ v: "ih", w: MOUTH_CAPS.ih, dur: 1.65 });
      i += 2;
      continue;
    }
    if (pair === "oo" || pair === "uu") {
      phonemes.push({ v: "ou", w: MOUTH_CAPS.ou, dur: 1.7 });
      i += 2;
      continue;
    }
    if (pair === "ai" || pair === "ae") {
      phonemes.push({ v: "ee", w: MOUTH_CAPS.ee * 0.95, dur: 1.65 });
      i += 2;
      continue;
    }
    if (pair === "ao" || pair === "au" || pair === "ow") {
      phonemes.push({ v: "oh", w: MOUTH_CAPS.oh, dur: 1.7 });
      i += 2;
      continue;
    }
    // Consonant digraphs (kh, gh, ch, jh, th, dh, ph, bh, sh, ng)
    if (pair === "ph" || pair === "bh") {
      phonemes.push({ v: "aa", w: 0, dur: 0.75, closed: true });
      i += 2;
      continue;
    }
    if (pair === "sh" || pair === "ch" || pair === "jh") {
      phonemes.push({ v: "ou", w: MOUTH_CAPS.ou * 0.56, dur: 0.85 });
      i += 2;
      continue;
    }
    if (pair === "th" || pair === "dh" || pair === "kh" || pair === "gh" || pair === "ng") {
      phonemes.push({ v: "ih", w: MOUTH_CAPS.ih * 0.34, dur: 0.7 });
      i += 2;
      continue;
    }

    // Single vowels & consonants
    if (ch === "a") phonemes.push({ v: "aa", w: MOUTH_CAPS.aa * 0.90, dur: 1.3 });
    else if (ch === "i" || ch === "y") phonemes.push({ v: "ih", w: MOUTH_CAPS.ih * 0.92, dur: 1.15 });
    else if (ch === "u" || ch === "w") phonemes.push({ v: "ou", w: MOUTH_CAPS.ou * 0.94, dur: 1.2 });
    else if (ch === "e") phonemes.push({ v: "ee", w: MOUTH_CAPS.ee * 0.94, dur: 1.2 });
    else if (ch === "o") phonemes.push({ v: "oh", w: MOUTH_CAPS.oh * 0.96, dur: 1.3 });
    else if (BILABIALS.has(ch)) phonemes.push({ v: "aa", w: 0, dur: 0.72, closed: true });
    else if (LABIODENTALS.has(ch)) phonemes.push({ v: "ih", w: MOUTH_CAPS.ih * 0.42, dur: 0.78 });
    else if (ALVEOLARS.has(ch)) phonemes.push({ v: "ee", w: MOUTH_CAPS.ee * 0.28, dur: 0.65 });
    else if (/[a-z\u0900-\u097F]/.test(ch)) phonemes.push({ v: "aa", w: MOUTH_CAPS.aa * 0.26, dur: 0.6 });
    i += 1;
  }

  return phonemes;
};

/**
 * Builds a timed viseme timeline aligned to Edge TTS WordBoundary timestamps when available.
 * Applies 32ms anticipation lead and clean closure frames at pauses and reply end.
 */
export const buildAccurateVisemeTimeline = ({
  text = "",
  wordBoundaries = null,
  durationMs = 0,
} = {}) => {
  const cleanText = String(text || "").trim();
  const hasQuestion = cleanText.includes("?");
  const hasExclamation = cleanText.includes("!");
  const timeline = [];

  if (!cleanText && (!Array.isArray(wordBoundaries) || wordBoundaries.length === 0)) {
    return { timeline: [], durationMs: 0, source: "empty", cues: { hasQuestion: false, hasExclamation: false } };
  }

  const pushLead = (tMs, v, w, cue = null) => {
    const adjusted = Math.max(0, Math.round(tMs - ANTICIPATION_MS));
    if (timeline.length > 0 && adjusted <= timeline[timeline.length - 1].t) {
      const prev = timeline[timeline.length - 1];
      // Preserve crisp bilabial zero closure over overlapping low consonant weights
      if (w === 0) {
        prev.w = 0;
        prev.v = v;
      } else if (w > prev.w) {
        prev.w = Number(w.toFixed(3));
        prev.v = v;
      }
      if (cue) prev.cue = cue;
      return;
    }
    const frame = { t: adjusted, v, w: Number(w.toFixed(3)) };
    if (cue) frame.cue = cue;
    timeline.push(frame);
  };

  if (Array.isArray(wordBoundaries) && wordBoundaries.length > 0) {
    for (let wi = 0; wi < wordBoundaries.length; wi += 1) {
      const wb = wordBoundaries[wi];
      const word = String(wb?.text || "").trim();
      const startMs = Math.max(0, Number(wb?.startMs) || 0);
      const endMs = Math.max(startMs + 60, Number(wb?.endMs) || startMs + 120);
      const spanMs = endMs - startMs;

      const phonemes = tokenizeWord(word);
      if (phonemes.length === 0) continue;

      const totalUnits = phonemes.reduce((acc, p) => acc + p.dur, 0) || 1;
      let cursor = startMs;
      // Subtle natural syllable-onset energy emphasis (first/longer words open slightly more)
      const wordStress = wi === 0 || spanMs > 280 ? 1.0 : 0.9;

      for (const p of phonemes) {
        const pDur = (p.dur / totalUnits) * spanMs;
        const w = p.closed ? 0 : Math.min(MOUTH_CAPS[p.v] || 0.7, p.w * wordStress);
        pushLead(cursor, p.v, w);
        cursor += pDur;
      }

      // Micro-closure gap between separated words (> 90ms gap)
      const nextStart = wi + 1 < wordBoundaries.length ? Number(wordBoundaries[wi + 1].startMs) || 0 : endMs + 220;
      if (nextStart - endMs > 90) {
        pushLead(endMs, "aa", 0, hasQuestion && wi === wordBoundaries.length - 1 ? "tilt" : null);
      }
    }

    const lastEnd = Number(wordBoundaries[wordBoundaries.length - 1]?.endMs) || 0;
    const finalDur = Math.max(durationMs || 0, lastEnd + 180);
    timeline.push({ t: Math.round(finalDur - 60), v: "aa", w: 0 });
    return {
      timeline,
      durationMs: Math.round(finalDur),
      source: "tts_meta",
      cues: { hasQuestion, hasExclamation },
    };
  }

  // Fallback proportional timeline when WordBoundary metadata isn't available
  const tokens = cleanText.split(/(\s+|[,;.?!।])/).filter((s) => s.length > 0);
  const rawUnits = [];
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) rawUnits.push({ pause: 0.9 });
    else if (tok === "," || tok === ";") rawUnits.push({ pause: 2.2 });
    else if (tok === "." || tok === "।") rawUnits.push({ pause: 3.4 });
    else if (tok === "?") rawUnits.push({ pause: 2.8, cue: "tilt" });
    else if (tok === "!") rawUnits.push({ pause: 2.8, cue: "boost" });
    else rawUnits.push(...tokenizeWord(tok));
  }
  const totalDurUnits = rawUnits.reduce((acc, u) => acc + (u.pause || u.dur || 1), 0) || 1;
  const targetMs = durationMs > 300 ? durationMs - 220 : Math.max(1200, cleanText.length * 65);
  let cursor = 80;
  for (const u of rawUnits) {
    const stepMs = ((u.pause || u.dur || 1) / totalDurUnits) * targetMs;
    if (u.pause) pushLead(cursor, "aa", 0, u.cue || null);
    else pushLead(cursor, u.v, u.closed ? 0 : u.w);
    cursor += stepMs;
  }
  const finalDur = Math.max(durationMs || 0, Math.round(cursor + 120));
  timeline.push({ t: Math.max(0, finalDur - 50), v: "aa", w: 0 });
  return {
    timeline,
    durationMs: finalDur,
    source: "fallback",
    cues: { hasQuestion, hasExclamation },
  };
};
