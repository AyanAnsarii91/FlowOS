/**
 * Dynamic response depth policy & sentence-boundary chunked TTS splitter.
 * Pure JS (zero external deps, 100% unit-testable in Node).
 */

const DEEP_EXPLAIN_RE = /\b(?:explain|detail|deep|elaborate|samjhao|samjha\s*do|batao\s+detail|poora|vistar|how\s+does|how\s+do|why\s+does|why\s+is|compare|difference\s+between|roadmap|tutorial|architecture|algorithm|black\s*hole|quantum|relativity|astronomy|neural\s*network|machine\s*learning|coding|programming|science|physics|biology|history|step\s*by\s*step)\b|विस्तार|समझाओ/i;

const ACTION_BRIEF_RE = /\b(?:open|kholo|khol|close|band\s*karo|scroll|tap|click|send|bhej|call|alarm|volume|brightness|wifi|wi-?fi|bluetooth|flashlight|torch|play|pause|stop|mute|skip|install|update|delete|trash|move|copy|rename|search\s+on)\b/i;

/**
 * Classifies turn depth based on intent, explicit action presence, and user's defaultDepth.
 * Returns { mode, maxOutputTokens, promptRule }.
 */
export const classifyResponseDepth = ({
    text = "",
    hasAction = false,
    defaultDepth = "adaptive",
} = {}) => {
    const clean = String(text || "").trim();
    const pref = ["concise", "adaptive", "detailed"].includes(defaultDepth) ? defaultDepth : "adaptive";

    if (hasAction || (ACTION_BRIEF_RE.test(clean) && !DEEP_EXPLAIN_RE.test(clean) && clean.split(/\s+/).length <= 10)) {
        return {
            mode: "action_brief",
            maxOutputTokens: 256,
            promptRule: "Keep reply ultra-brief (1-2 short neutral sentences, never pre-claim success).",
        };
    }

    if (pref === "detailed" || (pref === "adaptive" && DEEP_EXPLAIN_RE.test(clean))) {
        return {
            mode: "deep_explain",
            maxOutputTokens: 1536,
            promptRule: "No restrictive word cap — give a clear, engaging, thorough conversational explanation using short digestible paragraphs and real examples (zero robotic textbook filler). Match user's English or Roman Hinglish.",
        };
    }

    if (pref === "concise") {
        return {
            mode: "casual_chat",
            maxOutputTokens: 256,
            promptRule: "Keep reply concise and crisp (1-2 natural spoken sentences).",
        };
    }

    return {
        mode: "casual_chat",
        maxOutputTokens: 512,
        promptRule: "Reply naturally in 1-4 conversational sentences matching the user's energy and language.",
    };
};

/**
 * Splits long replies (> 38 words) cleanly on sentence/paragraph boundaries
 * into ~18-34 word ordered TTS chunks so audio starts fast and cancels cleanly on barge-in.
 */
export const splitSpeechChunks = (rawText = "", { minChunkWords = 18, maxChunkWords = 34, thresholdWords = 38 } = {}) => {
    const clean = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const totalWords = clean.split(/\s+/).filter(Boolean).length;
    if (totalWords <= thresholdWords) return [clean];

    const sentences = clean
        .split(/(?<=[.।?!])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

    const chunks = [];
    let current = [];
    let currentWords = 0;

    for (const sentence of sentences) {
        const sWords = sentence.split(/\s+/).filter(Boolean);
        if (sWords.length > maxChunkWords) {
            if (current.length) {
                chunks.push(current.join(" ").trim());
                current = [];
                currentWords = 0;
            }
            for (let i = 0; i < sWords.length; i += maxChunkWords) {
                chunks.push(sWords.slice(i, i + maxChunkWords).join(" ").trim());
            }
            continue;
        }

        if (currentWords > 0 && currentWords + sWords.length > maxChunkWords && currentWords >= minChunkWords) {
            chunks.push(current.join(" ").trim());
            current = [sentence];
            currentWords = sWords.length;
        } else if (currentWords > 0 && currentWords + sWords.length > maxChunkWords) {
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
