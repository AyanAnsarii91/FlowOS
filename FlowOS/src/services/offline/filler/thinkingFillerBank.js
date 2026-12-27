/**
 * Natural, varied, short (2-5 word) contextual thinking cues for offline LFM 2.5 latency masking.
 * Pure JS (zero RN/LLM deps) — strictly truthful (never claims "searching the web" offline!).
 */

const FILLER_BANK = {
  learning: {
    en: [
      "Hmm, let's unpack that.",
      "Good question, one sec.",
      "Let me think through that.",
      "Interesting topic, thinking now.",
    ],
    hinglish: [
      "Achha sawal hai, batata hoon.",
      "Hmm, ek second sochne do.",
      "Interesting hai, abhi batata hoon.",
      "Chalo ise simple samjhata hoon.",
    ],
  },
  device_check: {
    en: [
      "Checking your phone status.",
      "One second, looking now.",
      "Let me check that quickly.",
    ],
    hinglish: [
      "Check kar raha hoon.",
      "Ek second, dekh raha hoon.",
      "Abhi phone status dekhta hoon.",
    ],
  },
  memory_recall: {
    en: [
      "Let me recall that.",
      "Checking my notes quickly.",
      "One sec, thinking back.",
    ],
    hinglish: [
      "Yaad kar raha hoon.",
      "Ek second, notes dekhta hoon.",
      "Soch ke batata hoon.",
    ],
  },
  general: {
    en: [
      "Hmm, one second.",
      "Let me think a bit.",
      "Thinking through that now.",
      "Give me a quick moment.",
      "Alright, let me check.",
    ],
    hinglish: [
      "Hmm, ek second...",
      "Soch ke batata hoon.",
      "Ruko, soch raha hoon.",
      "Ek pal, batata hoon.",
      "Achha, ek second ruko.",
    ],
  },
};

const SECOND_SOFT_CUE = {
  en: ["Almost there, one moment.", "Still thinking, nearly ready."],
  hinglish: ["Bas ek second aur.", "Lagbhag ho gaya, ruko."],
};

const MAX_RECENT = 4;
let recentPlayed = [];

export const classifyFillerIntent = (query = "") => {
  const q = String(query || "").toLowerCase();
  if (/\b(?:explain|detail|samjhao|why|how|astronomy|quantum|science|ml|coding|physics|black\s*hole)\b/.test(q)) {
    return "learning";
  }
  if (/\b(?:battery|wifi|wi-?fi|volume|brightness|bluetooth|time|date|storage|phone|status)\b/.test(q)) {
    return "device_check";
  }
  if (/\b(?:remember|yaad|plan|promise|note|schedule|kal|meeting|saved|memory)\b/.test(q)) {
    return "memory_recall";
  }
  return "general";
};

/**
 * Picks a contextual non-repeating cue (excludes last 4 played).
 */
export const pickThinkingFiller = ({
  intent = "general",
  language = "hinglish",
  isSecondCue = false,
} = {}) => {
  const lang = language === "english" || language === "en" ? "en" : "hinglish";
  const pool = isSecondCue
    ? SECOND_SOFT_CUE[lang]
    : (FILLER_BANK[intent]?.[lang] || FILLER_BANK.general[lang]);

  const candidates = pool.filter((phrase) => !recentPlayed.includes(phrase));
  const list = candidates.length > 0 ? candidates : pool;
  const pick = list[Math.floor(Math.random() * list.length)] || list[0];

  recentPlayed.push(pick);
  while (recentPlayed.length > MAX_RECENT) recentPlayed.shift();
  return pick;
};

export const resetFillerHistory = () => {
  recentPlayed = [];
};

export const getAllFillerPhrases = (language = "hinglish") => {
  const lang = language === "english" || language === "en" ? "en" : "hinglish";
  return Object.values(FILLER_BANK).flatMap((group) => group[lang] || []);
};
