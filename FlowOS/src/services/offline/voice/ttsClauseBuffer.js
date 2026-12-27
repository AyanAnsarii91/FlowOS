/**
 * Adaptive single-shot vs clause-streaming buffer for offline LLM -> TTS.
 * Uses localVoiceProfile.sanitizeVoiceStreamText() so <think>...</think>,
 * markdown, stray JSON, and stop artifacts NEVER reach TTS.
 * Short replies (<= 14 words) play in 1 clean shot (zero buf_ms inter-chunk gap);
 * longer replies (> 14 words) flush Clause 1 early into the serial queue.
 */
import { sanitizeVoiceStreamText } from "../llm/localVoiceProfile";

const ABBREV_RE = /(?:^|\s)(?:dr|mr|mrs|ms|prof|sr|jr|st|vs|etc|e\.g|i\.e)\.$/i;
const SENTENCE_END_RE = /[.।?!\n]\s*$/;
const INTERNAL_BOUNDARY_RE = /([.।?!\n,]+)\s+/;

const countWords = (s) => (String(s || "").trim() ? String(s).trim().split(/\s+/).length : 0);

/** Shared cleaner used across offlineTurnLoop & localTtsService. */
export const cleanSpokenText = (raw = "") => sanitizeVoiceStreamText(raw, { isFinal: true }).text;

export const extractStreamingReplyText = (rawAccum = "", isFinal = false) =>
  sanitizeVoiceStreamText(rawAccum, { isFinal });

export const createTtsClauseBuffer = ({ onClause, holdShortWords = 14 } = {}) => {
  let rawAccum = "";
  let emittedLen = 0;
  let chunkIndex = 0;
  const emittedText = [];

  const emitChunk = (raw) => {
    const clean = cleanSpokenText(raw);
    if (!clean || clean.length < 2) return;
    chunkIndex += 1;
    emittedText.push(clean);
    onClause?.(clean, chunkIndex);
  };

  const tryFlush = (force = false) => {
    const { text: fullText, buffered } = sanitizeVoiceStreamText(rawAccum, { isFinal: force });
    if (buffered && !force) return; // Wait for </think> before speaking
    if (!fullText || fullText.length <= emittedLen) return;
    const pending = fullText.slice(emittedLen);

    if (force) {
      emittedLen = fullText.length;
      emitChunk(pending);
      return;
    }

    const totalWords = countWords(fullText);
    const words = countWords(pending);
    const isFirst = chunkIndex === 0;

    // Single-shot optimization: keep short replies (<= 14 words) intact until EOS
    if (isFirst && holdShortWords > 0 && totalWords <= holdShortWords) return;

    const minFirstChars = 14;
    if (/\d\.\s*$/.test(pending) || ABBREV_RE.test(pending.trimEnd())) return;

    // Flush at internal sentence/comma boundary (handles multi-word chunks with trailing space)
    if (pending.length >= minFirstChars) {
      const bm = pending.match(INTERNAL_BOUNDARY_RE);
      if (bm && typeof bm.index === "number") {
        const cutEnd = bm.index + bm[0].length;
        const head = pending.slice(0, cutEnd);
        if (!/\d\.$/.test(head.trimEnd()) && !ABBREV_RE.test(head.trimEnd()) && head.trim().length >= (isFirst ? 10 : 12)) {
          emittedLen += cutEnd;
          emitChunk(head);
          return;
        }
      }
    }

    if (SENTENCE_END_RE.test(pending) && (pending.trim().length >= 8 || words >= 2)) {
      emittedLen = fullText.length;
      emitChunk(pending);
      return;
    }

    if (isFirst) {
      if ((/,\s*$/.test(pending) && pending.trim().length >= minFirstChars) || (words >= 8 && pending.trim().length >= minFirstChars)) {
        const lastSpace = pending.trimEnd().lastIndexOf(" ");
        if (lastSpace >= 10) {
          const head = pending.slice(0, lastSpace);
          emittedLen += lastSpace;
          emitChunk(head);
        }
      }
      return;
    }

    if (words >= 12) {
      const lastSpace = pending.trimEnd().lastIndexOf(" ");
      if (lastSpace >= 16) {
        const head = pending.slice(0, lastSpace);
        emittedLen += lastSpace;
        emitChunk(head);
      }
    }
  };

  return {
    pushToken(tok = "") {
      if (!tok) return;
      rawAccum += tok;
      tryFlush(false);
    },
    flushRemaining() {
      tryFlush(true);
    },
    getRawText() {
      return rawAccum;
    },
    getEmittedText() {
      return emittedText.join(" ").trim();
    },
    getChunkCount() {
      return chunkIndex;
    },
  };
};
