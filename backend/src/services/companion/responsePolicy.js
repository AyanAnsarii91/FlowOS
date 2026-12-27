/**
 * Dynamic response depth policy, word-target parser & sentence-boundary chunked TTS splitter.
 * Pure JS (zero external deps, 100% unit-testable in Node).
 */

const DEEP_EXPLAIN_RE = /\b(?:essay|story|speech|sunao|paragraph|poem|notes|write|expand|sikhao|explain|detail|in\s+detail|in\s+depth|deep|elaborate|samjhao|samjha\s*do|batao\s+detail|poora|vistar|how\s+does|how\s+do|why\s+does|why\s+is|compare|difference\s+between|roadmap|tutorial|architecture|algorithm|black\s*hole|quantum|relativity|astronomy|neural\s*network|machine\s*learning|coding|programming|science|physics|biology|history|step\s*by\s*step)\b|विस्तार|समझाओ|निबंध|कहानी/i;

const ACTION_BRIEF_RE = /\b(?:open|kholo|khol|close|band\s*karo|scroll|tap|click|send|bhej|call|alarm|volume|brightness|wifi|wi-?fi|bluetooth|flashlight|torch|play|pause|stop|mute|skip|install|update|delete|trash|move|copy|rename|search\s+on)\b/i;

const WORD_COUNT_RE = /\b(\d{2,4})\s*(?:words?|shabd|शब्द)\b/i;

/**
 * Extracts explicit numeric word target (e.g., "300 words mein" -> 300), clamped 50..1200.
 */
export const parseRequestedWordCount = (text = "") => {
    const m = String(text || "").match(WORD_COUNT_RE);
    if (!m?.[1]) return null;
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n < 50) return null;
    return Math.min(1200, Math.round(n));
};

/**
 * Builds ONE contradiction-free self-routing depth rule for raw audio-shot turns
 * (where transcript is unknown before Gemini listens).
 */
export const buildAudioShotDepthRule = ({ companionPrefs = null, replyLangOverride = null } = {}) => {
    const prefDepth = ["concise", "adaptive", "detailed"].includes(companionPrefs?.defaultDepth)
        ? companionPrefs.defaultDepth
        : "adaptive";
    const prefTone = companionPrefs?.tone ? ` Tone: ${companionPrefs.tone}.` : "";
    const langRule = replyLangOverride === "en"
        ? "LANGUAGE OVERRIDE: Reply in clear, natural ENGLISH only (no Roman Hinglish) for an English-only local TTS voice."
        : "LANGUAGE: Match the user's spoken language (Hinglish/Hindi -> natural Roman Hinglish; English -> clear English; NEVER Devanagari).";

    const depthLine = prefDepth === "detailed"
        ? "User prefers DETAILED explanations — give thorough answers on questions, while keeping device actions crisp (1-2 sentences)."
        : prefDepth === "concise"
            ? "User prefers CONCISE replies on casual chat, EXCEPT when explicitly asked for an essay/story/speech/detail/word-count — always fulfill explicit length requests in full!"
            : "Self-route depth: (1) Device/UI actions/alarms/confirmations: 1-2 short neutral sentences. (2) Casual chat: 1-4 natural sentences. (3) Long-form / learning / essay / story / speech / explain / sunao / samjhao / detail / explicit word count (e.g. '300 words'): FULFILL THE FULL REQUESTED DEPTH & WORD COUNT across clean flowing paragraphs (NEVER summarize a 300-word essay into 1 sentence!).";

    return `${depthLine}${prefTone} ${langRule}`;
};

/**
 * Classifies turn depth when transcript/text is known.
 * Returns { mode, targetWords, maxOutputTokens, promptRule }.
 */
export const classifyResponseDepth = ({
    text = "",
    hasAction = false,
    defaultDepth = "adaptive",
} = {}) => {
    const clean = String(text || "").trim();
    const pref = ["concise", "adaptive", "detailed"].includes(defaultDepth) ? defaultDepth : "adaptive";
    const targetWords = parseRequestedWordCount(clean);

    if (hasAction || (ACTION_BRIEF_RE.test(clean) && !DEEP_EXPLAIN_RE.test(clean) && !targetWords && clean.split(/\s+/).length <= 10)) {
        return {
            mode: "action_brief",
            targetWords: null,
            maxOutputTokens: 256,
            promptRule: "Keep reply ultra-brief (1-2 short neutral sentences, never pre-claim success).",
        };
    }

    if (targetWords || pref === "detailed" || (pref === "adaptive" && DEEP_EXPLAIN_RE.test(clean))) {
        const neededTokens = targetWords ? Math.min(2400, Math.max(1536, Math.round(targetWords * 2.6))) : 2048;
        const targetHint = targetWords
            ? ` Write approximately ${targetWords} actual words (${Math.round(targetWords * 0.9)}-${Math.round(targetWords * 1.15)} words) across clean flowing paragraphs — do NOT summarize into 1 sentence.`
            : " Give a clear, engaging, thorough conversational explanation using short digestible paragraphs and real examples (zero robotic textbook filler).";
        return {
            mode: "deep_explain",
            targetWords: targetWords || null,
            maxOutputTokens: neededTokens,
            promptRule: `No restrictive short-word cap.${targetHint} Match user's English or Roman Hinglish.`,
        };
    }

    if (pref === "concise") {
        return {
            mode: "casual_chat",
            targetWords: null,
            maxOutputTokens: 256,
            promptRule: "Keep reply concise and crisp (1-2 natural spoken sentences).",
        };
    }

    return {
        mode: "casual_chat",
        targetWords: null,
        maxOutputTokens: 512,
        promptRule: "Reply naturally in 1-4 conversational sentences matching the user's energy and language.",
    };
};

/**
 * Splits long replies (> thresholdWords) cleanly on sentence boundaries into ordered TTS chunks.
 */
export const splitSpeechChunks = (rawText = "", { minChunkWords = 18, maxChunkWords = 34, thresholdWords = 38 } = {}) => {
    const clean = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const totalWords = clean.split(/\s+/).filter(Boolean).length;
    if (totalWords <= thresholdWords) return [clean];

    const sentences = clean.split(/(?<=[.।?!])\s+/).map((s) => s.trim()).filter(Boolean);
    const chunks = [];
    let current = [];
    let currentWords = 0;

    for (const sentence of sentences) {
        const sWords = sentence.split(/\s+/).filter(Boolean);
        if (sWords.length > maxChunkWords) {
            if (current.length) { chunks.push(current.join(" ").trim()); current = []; currentWords = 0; }
            for (let i = 0; i < sWords.length; i += maxChunkWords) {
                chunks.push(sWords.slice(i, i + maxChunkWords).join(" ").trim());
            }
            continue;
        }
        if (currentWords > 0 && currentWords + sWords.length > maxChunkWords) {
            chunks.push(current.join(" ").trim());
            current = [sentence];
            currentWords = sWords.length;
        } else {
            current.push(sentence);
            currentWords += sWords.length;
        }
    }
    if (current.length) chunks.push(current.join(" ").trim());
    return chunks.filter(Boolean);
};
