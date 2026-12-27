/**
 * Model-agnostic plain-text voice profile helper for ANY local LiteRT-LM model.
 * Eliminates JSON wrapper / pipe hallucinations, strips reasoning & stop tokens,
 * tunes token budgets from rolling tok/s, and infers avatar mood in pure JS.
 */

const DETAIL_QUERY_RE = /\b(detail|explain|elaborate|list|steps|poora|vistar|samjhao|why|how does|compare)\b|विस्तार|समझाओ|पूरा/i;
const THINK_BLOCK_RE = /<think>[\s\S]*?<\/think>/gi;
const STOP_ARTIFACT_RE = /(?:<end_of_turn>|<start_of_turn>|<\|im_end\|>|<\|im_start\|>|<\|eot_id\|>|<\|end\|>|<\/s>|<s>|(?:\n|\s)(?:User|Human|Assistant)\s*:[\s\S]*$)/gi;
const JSON_REPLY_RE = /"reply"\s*:\s*"((?:\\.|[^"\\])*)/i;

const HINDI_EXAMPLE = 'उदाहरण: "मैं फ्लो ओएस हूँ, बताइए क्या मदद करूँ?"';

const DEVANAGARI_HINT_RE = /[\u0900-\u097F]|\b(?:hindi|hinglish|batao|bataiye|kya hai|kaise|tumko|aati|kaisa|kaisi|samjhao|bolo|bologe|mujhe|aapko)\b/i;

/**
 * Detects whether a user turn expects Devanagari Hindi output (which uses ~2-3x
 * more tokens per word than English on typical local tokenizers).
 */
export const detectQueryScript = (prompt = "", voiceCaps = null) => {
  if (voiceCaps?.hasHi && !voiceCaps?.hasEn) return "hi";
  if (DEVANAGARI_HINT_RE.test(String(prompt || "")) && voiceCaps?.hasHi !== false) return "hi";
  return "en";
};

/**
 * Script-aware voice token budget:
 * - English (en): concise 24-28 tok (18-22 in <3 t/s thermal mode, 56 detail)
 * - Hindi Devanagari (hi): generous 48-56 tok (prevents mid-word 26-tok clips!), 72-80 detail
 */
export const getVoiceTokenBudget = ({
  prompt = "",
  script = null,
  voiceCaps = null,
  rollingTokPerSec = 0,
  modelId = "",
  userMaxTokens = 28,
} = {}) => {
  const wantsDetail = DETAIL_QUERY_RE.test(String(prompt || ""));
  const resolvedScript = script || detectQueryScript(prompt, voiceCaps);
  const userCap = Math.max(24, Number(userMaxTokens) || 28);
  const id = String(modelId || "").toLowerCase();

  if (resolvedScript === "hi") {
    return wantsDetail ? 76 : 52;
  }

  let base = 28;
  if (/(?:^|[^0-9.])(?:0\.5b|0\.6b|tiny|mini)\b|qwen.*0\.5/.test(id)) base = 32;
  else if (/(?:^|[^0-9.])(?:2b|e2b|3b|4b)\b|gemma/.test(id)) base = 26;
  if (rollingTokPerSec > 0 && rollingTokPerSec < 3.0) base = Math.min(base, 22);

  if (wantsDetail) {
    return Math.min(56, Math.max(48, Math.round(userCap * 2)));
  }
  return Math.min(base, userCap <= 28 ? base : Math.max(base, 28));
};

/**
 * When generation stops at max_tokens mid-sentence or mid-quote, trim back to the
 * last complete sentence boundary (. । ? !) and strip dangling unmatched quotes.
 */
export const trimToCompleteSentence = (text = "") => {
  let s = String(text || "").trim();
  if (!s) return "";

  const matches = [...s.matchAll(/[.।?!]["']?(?=\s|$)/g)];
  if (matches.length > 0) {
    const last = matches[matches.length - 1];
    const endIdx = last.index + last[0].length;
    if (endIdx >= 8) s = s.slice(0, endIdx).trim();
  }

  // Strip dangling unmatched double quote (e.g. `In Hindi, we say "हम हर विषय को`)
  const quoteCount = (s.match(/"/g) || []).length;
  if (quoteCount % 2 === 1) {
    const lastQ = s.lastIndexOf('"');
    const before = s.slice(0, lastQ).trim();
    if (before.length >= 6 && !/^(?:in hindi|hindi mein|say|meaning)\b/i.test(s.slice(lastQ + 1))) {
      s = s.replace(/"/g, "").trim();
    } else {
      s = s.replace(/"/g, "").trim();
    }
  }
  return s;
};

/**
 * Minimal plain-text system prompt (~25-35 tokens) for fast TTFT across ANY local LLM.
 */
export const isSmallEnglishModel = (modelId = "") =>
  /(?:lfm.*1\.2b|0\.5b|0\.6b|tiny|mini)/i.test(String(modelId || ""));

export const buildPlainVoiceSystemPrompt = ({
  hasHi = false,
  hasEn = false,
  personaStyle = "concise",
  customOverride = "",
  modelId = "",
} = {}) => {
  const custom = String(customOverride || "").trim();
  if (custom) return custom;

  const tone =
    personaStyle === "friendly"
      ? "Be warm and natural."
      : personaStyle === "coder"
        ? "Be direct and technical."
        : "Be warm, natural, and helpful (never robotic like 'I understand you.').";

  const smallEn = isSmallEnglishModel(modelId);
  let langRule = smallEn
    ? "Reply in clear natural English (1 helpful sentence, 8-18 words). If asked to speak complex Hindi offline, answer honestly in simple English that offline Hindi quality is limited on this small model."
    : "You speak both English and Hindi. Reply in ONE language only — match the user's language. Never translate your answer. Never write 'In English:' or 'In Hindi:'.";
  if (hasHi && !hasEn) {
    langRule = `Reply ONLY in simple Devanagari Hindi. No English words or translations. ${HINDI_EXAMPLE}`;
  } else if (!hasHi && hasEn) {
    langRule = "Reply ONLY in clear, natural English. Never translate your answer.";
  }

  return [
    "You are FlowOS, a helpful voice companion.",
    tone,
    langRule,
    "1 crisp spoken sentence (8-18 words), plain text only, no JSON, no markdown.",
  ].filter(Boolean).join(" ");
};

/**
 * Cross-model stream sanitizer safe for thinking models, markdown, accidental JSON,
 * and stop-sequence leaks. Returns { text, buffered } where buffered=true means an
 * unclosed <think> block is still streaming (hold TTS output until </think>).
 */
export const sanitizeVoiceStreamText = (raw = "", { isFinal = false } = {}) => {
  let s = String(raw || "");
  if (!s) return { text: "", buffered: false };

  // Strip completed <think>...</think> blocks
  s = s.replace(THINK_BLOCK_RE, " ");

  // Hold output while an unclosed <think> block is still streaming
  const openThinkIdx = s.search(/<think>/i);
  if (openThinkIdx !== -1) {
    if (!isFinal) {
      return { text: cleanFlatText(s.slice(0, openThinkIdx)), buffered: true };
    }
    s = s.slice(0, openThinkIdx);
  }

  return { text: cleanFlatText(s), buffered: false };
};

const cleanFlatText = (input = "") => {
  let s = String(input || "").trim();
  if (!s) return "";

  // Strip accidental code fences
  s = s.replace(/```(?:json)?/gi, " ");

  // Extract "reply" if a model ignores plain-text mode and emits JSON
  if (/^\s*\{/.test(s) || /"reply"\s*:/i.test(s)) {
    const m = s.match(JSON_REPLY_RE);
    if (m?.[1]) {
      s = m[1];
    } else if (/^\s*\{/.test(s) && !s.includes("}")) {
      return ""; // partial JSON header still streaming
    }
  }

  // Strip stop tokens, role bleed, and broken UTF-8 replacement chars
  s = s.replace(/\uFFFD/g, "").replace(STOP_ARTIFACT_RE, " ");

  // Strip dual-language translation tails ("In English: ...", "\nIn Hindi: ...")
  const transIdx = s.search(/(?:\r?\n|\s+)(?:In\s+)?(?:English|Hindi|Hinglish)\s*:/i);
  if (transIdx > 4) {
    s = s.slice(0, transIdx).trim();
  }

  // Cut trailing secondary paragraphs / hallucinated dialogue turns
  const dblNl = s.indexOf("\n\n");
  if (dblNl > 4) s = s.slice(0, dblNl);

  // Clean escaped sequences, JSON residue, markdown bullets/emphasis
  s = s
    .replace(/\\n/g, " ")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/[{}[\]`*_#~|]+/g, " ")
    .replace(/\s+([,.!?;:।])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  return s;
};

/**
 * Zero-LLM lightweight avatar mood heuristic from final spoken text.
 */
export const inferMoodFromText = (text = "") => {
  const s = String(text || "").toLowerCase();
  if (!s) return "neutral";
  if (/\b(sorry|maaf|afsos|sad|problem|error|failed|nahi hua|unfortunately)\b|माफ़|माफ|खेद|दुख/.test(s)) {
    return "empathetic";
  }
  if (/[?？]|\b(kya|kaise|kyun|which|what|how|want me to|batao)\b|क्या|कैसे|कौन/.test(s)) {
    return "curious";
  }
  if (/\b(great|awesome|done|happy|glad|welcome|namaste|hello|hi|shukriya|dhanyavaad|badhiya|mast)\b|नमस्ते|धन्यवाद|बढ़िया|खुशी|मदद/.test(s)) {
    return "happy";
  }
  if (/\b(opening|scrolling|checking|updating|starting|focus|timer|switching|khol|kar raha)\b|खोल|चेक|शुरू/.test(s)) {
    return "focused";
  }
  return "neutral";
};

/**
 * Compact context builder (<= 2 recent turns + brief active focus snippet)
 * so prompt prefill stays fast across turns and local models.
 */
export const buildCompactVoiceContext = (userText, { focusSnippet = "", recentTurns = [] } = {}) => {
  const cleanUser = String(userText || "").trim();
  const parts = [];
  if (Array.isArray(recentTurns) && recentTurns.length > 0) {
    const tail = recentTurns.slice(-2);
    for (const t of tail) {
      if (t?.u) parts.push(`U: ${String(t.u).slice(0, 70)}`);
      if (t?.a) parts.push(`A: ${String(t.a).slice(0, 70)}`);
    }
  }
  if (focusSnippet && /Active block:/i.test(focusSnippet)) {
    parts.push(`Focus: ${String(focusSnippet).replace(/\s+/g, " ").slice(0, 140)}`);
  }
  if (!parts.length) return cleanUser;
  return `[${parts.join(" | ")}]\n${cleanUser}`;
};
