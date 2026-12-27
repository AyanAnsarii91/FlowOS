/**
 * Pure pre-TTS output verifier for FlowOS offline voice replies (zero LLM/RN deps).
 * Checks:
 *  1. Leaked prompt rules / meta phrasing (stripped cleanly)
 *  2. Devanagari gibberish on small English-centric models (honest fallback ONLY if query was Hindi)
 *  3. Contradicted battery % vs verified tool truth (substitutes fallbackDirectReply)
 *  4. Robotic filler suppression when grounded reply exists
 *  5. Crisp spoken length cap (<= 22 words on sentence boundary)
 */

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const HINDI_QUERY_RE = /[\u0900-\u097F]|\b(?:hindi\s+mein|hindi\s+me|batao|bataiye|kaise|kya\s+hai|samjhao|bolo|bologe|mujhe|aapko|tumko)\b/i;

const LEAKED_RULE_PATTERNS = [
  /offline\s+hindi\s+quality\s+is\s+limited[^.!?]*[.!?]?/gi,
  /i\s+follow\s+these\s+rules[^.!?]*[.!?]?/gi,
  /as\s+an\s+ai\s+(?:voice\s+)?(?:companion|assistant|language\s+model)[^.!?]*[.!?]?/gi,
  /reply\s+(?:only\s+)?in\s+(?:one\s+language|clear|natural|simple)[^.!?]*[.!?]?/gi,
  /maximum\s+1\s+(?:short\s+)?sentence[^.!?]*[.!?]?/gi,
];

const ROBOTIC_FILLER_RE = /^(?:i\s+understand\s+you\.?|i'?m\s+here\s+to\s+help(?:\s+you)?(?:\s+with\s+your\s+questions)?\.?|sure,?\s+i\s+can\s+help\s+with\s+that\.?|okay,?\s+got\s+it\.?)$/i;

const trimToMaxWords = (text, maxWords = 22) => {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return String(text || "").trim();
  const clipped = words.slice(0, maxWords).join(" ");
  const sentEnd = clipped.match(/^(.{12,}?[.।?!])/);
  if (sentEnd) return sentEnd[1].trim();
  return `${clipped.replace(/[,;:\-]+$/, "")}.`;
};

const isSmallEn = (modelId = "") =>
  /(?:lfm.*1\.2b|0\.5b|0\.6b|tiny|mini)/i.test(String(modelId || ""));

/**
 * Verifies and cleans a candidate LLM reply right before TTS synthesis.
 * Returns { text, replaced, reasons }.
 */
const LEARNING_EXPLAIN_RE = /\b(?:explain|detail|deep|elaborate|samjhao|samjha\s*do|poora|vistar|how\s+does|why\s+does|astronomy|quantum|science|coding|machine\s+learning|black\s*hole)\b|विस्तार|समझाओ/i;

export const verifyOfflineReply = ({
  reply = "",
  userQuery = "",
  facts = null,
  fallbackDirectReply = null,
  modelId = "lfm2.5-1.2b-instruct",
  maxWords = null,
} = {}) => {
  const isLearning = LEARNING_EXPLAIN_RE.test(String(userQuery || ""));
  const effectiveMaxWords = Number.isFinite(Number(maxWords)) && Number(maxWords) > 0
    ? Number(maxWords)
    : (isLearning ? 140 : 28);
  const reasons = [];
  let text = String(reply || "").replace(/\s+/g, " ").trim();
  const queryIsHindi = HINDI_QUERY_RE.test(String(userQuery || ""));
  const smallModel = isSmallEn(modelId);

  // 1. Strip leaked system-prompt rules / meta phrases
  for (const re of LEAKED_RULE_PATTERNS) {
    if (re.test(text)) {
      re.lastIndex = 0;
      text = text.replace(re, " ").replace(/\s+/g, " ").trim();
      reasons.push("stripped_prompt_leak");
    }
  }

  // 2. Reject Devanagari gibberish on small English-centric models
  if (smallModel && DEVANAGARI_RE.test(text)) {
    reasons.push("blocked_small_model_hindi");
    return {
      text: queryIsHindi
        ? "Offline Hindi is limited on this small model. Please switch to English or Cloud mode."
        : (fallbackDirectReply || "Could you repeat that in English?"),
      replaced: true,
      reasons,
    };
  }

  // If stripping meta text left nothing on a Hindi query, return honest message
  if (!text && queryIsHindi && smallModel) {
    reasons.push("empty_after_strip_hindi");
    return {
      text: "Offline Hindi is limited on this small model. Please switch to English or Cloud mode.",
      replaced: true,
      reasons,
    };
  }

  // 3. Verify battery percentage against grounded tool truth
  if (facts && typeof facts.batteryPct === "number") {
    const pctMatch = text.match(/\b(\d{1,3})\s*(?:%|\bpercent\b)/i);
    if (pctMatch) {
      const claimed = Number(pctMatch[1]);
      if (Number.isFinite(claimed) && Math.abs(claimed - facts.batteryPct) > 2) {
        reasons.push(`battery_mismatch_${claimed}_vs_${facts.batteryPct}`);
        if (fallbackDirectReply) {
          return { text: fallbackDirectReply, replaced: true, reasons };
        }
        text = text.replace(pctMatch[0], `${facts.batteryPct}%`);
      }
    }
  }

  // 4. Replace robotic filler when a grounded factual fallback exists
  if (ROBOTIC_FILLER_RE.test(text) && fallbackDirectReply) {
    reasons.push("replaced_robotic_filler");
    return { text: fallbackDirectReply, replaced: true, reasons };
  }

  // 5. Fallback if empty after cleanup
  if (!text) {
    if (fallbackDirectReply) {
      reasons.push("empty_used_fallback");
      return { text: fallbackDirectReply, replaced: true, reasons };
    }
    return { text: "", replaced: false, reasons };
  }

  // 6. Enforce adaptive spoken word cap (<=28w casual/tool, <=140w learning/explain)
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  if (wordCount > effectiveMaxWords) {
    text = trimToMaxWords(text, effectiveMaxWords);
    reasons.push("trimmed_length");
  }

  return { text, replaced: false, reasons };
};
