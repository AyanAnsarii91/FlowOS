/**
 * Adaptive floor-relative VAD thresholds, PCM silence trimmer,
 * and Whisper repetition/loop deduplicator (pure JS, zero deps).
 */

export const BARGE_IN_MIN_DB = -16; // Hard floor so fans/claps/TV chatter don't cut TTS mid-sentence
export const BARGE_IN_FLOOR_MARGIN_DB = 22;
export const BARGE_IN_CONSECUTIVE_HITS = 4; // ~880ms sustained loud user speech required

/**
 * Pure barge-in gate: rejects brief room spikes/fans/TV bleed while keeping
 * sustained loud speech interruption responsive.
 */
export const shouldTriggerBargeIn = ({ db, ambientFloorDb = -50, hits = 0 } = {}) => {
  if (typeof db !== "number" || !Number.isFinite(db)) return { trigger: false, nextHits: 0, thresholdDb: BARGE_IN_MIN_DB };
  const floor = Number.isFinite(ambientFloorDb) ? Math.max(-75, Math.min(-32, ambientFloorDb)) : -50;
  const thresholdDb = Math.max(BARGE_IN_MIN_DB, floor + BARGE_IN_FLOOR_MARGIN_DB);
  if (db > thresholdDb) {
    const nextHits = hits + 1;
    return { trigger: nextHits >= BARGE_IN_CONSECUTIVE_HITS, nextHits, thresholdDb };
  }
  return { trigger: false, nextHits: 0, thresholdDb };
};

export const dbToLinear = (db) => Math.pow(10, Number(db) / 20);

export const chunkRmsDb = (floatChunk) => {
  if (!floatChunk || !floatChunk.length) return -100;
  let sum = 0;
  for (let i = 0; i < floatChunk.length; i += 1) sum += floatChunk[i] * floatChunk[i];
  const rms = Math.sqrt(sum / floatChunk.length);
  if (rms <= 0.00001) return -100;
  return 20 * Math.log10(rms);
};

/**
 * Computes onset, trailing-silence, and trimmer thresholds anchored to the
 * session's measured ambient floor_db so -45 dB room noise trims cleanly
 * while -20 dB speech stays intact.
 */
export const computeAdaptiveThresholds = (floorDb = -50) => {
  const f = Number.isFinite(floorDb) ? Math.max(-75, Math.min(-32, floorDb)) : -50;
  const onsetDb = Math.max(-34, Math.min(-24, f + 14));
  const silenceDb = Math.max(-38.5, Math.min(-28, f + 9));
  const trimThreshDb = Math.max(f + 14, -36);
  return {
    floorDb: f,
    onsetDb,
    silenceDb,
    trimThreshDb,
    trimAmpThresh: dbToLinear(trimThreshDb),
  };
};

/**
 * Trims leading/trailing ambient noise using floor-relative amplitude threshold
 * while keeping safe 200ms pre-roll and 220ms post-roll padding.
 */
export const trimPcmAdaptive = (rawBuf, totalSamples, floorDb, sampleRate = 16000) => {
  const len = Math.max(0, Math.min(rawBuf?.length || 0, Number(totalSamples) || 0));
  if (!len) {
    return { trimStart: 0, trimEnd: 0, trimmedLen: 0, trimPct: 0, trimThreshDb: -36 };
  }
  const { trimThreshDb, trimAmpThresh } = computeAdaptiveThresholds(floorDb);
  const prePad = Math.round(sampleRate * 0.2); // 200ms pre-roll
  const postPad = Math.round(sampleRate * 0.22); // 220ms post-roll

  // Scan with short 10ms window peak to ignore single-sample electrical spikes
  const win = Math.max(1, Math.round(sampleRate * 0.01));
  const activeHit = (idx) => {
    const end = Math.min(len, idx + win);
    let sq = 0;
    for (let j = idx; j < end; j += 1) sq += rawBuf[j] * rawBuf[j];
    const rms = Math.sqrt(sq / Math.max(1, end - idx));
    return rms >= trimAmpThresh;
  };

  let firstActive = -1;
  for (let i = 0; i < len; i += win) {
    if (activeHit(i)) { firstActive = i; break; }
  }
  if (firstActive === -1) {
    return { trimStart: 0, trimEnd: 0, trimmedLen: 0, trimPct: 100, trimThreshDb };
  }

  let lastActive = firstActive;
  for (let i = Math.max(firstActive, len - win); i >= firstActive; i -= win) {
    if (activeHit(i)) { lastActive = Math.min(len, i + win); break; }
  }

  const trimStart = Math.max(0, firstActive - prePad);
  const trimEnd = Math.min(len, lastActive + postPad);
  const trimmedLen = Math.max(0, trimEnd - trimStart);
  const trimPct = Math.round(((len - trimmedLen) / len) * 100);
  return { trimStart, trimEnd, trimmedLen, trimPct, trimThreshDb };
};

const HALLUCINATION_RE = /^(?:\s*[\(\[][^\)\]]+[\)\]]\s*)+$|^\s*(?:thank you for watching|thanks for watching|subtitles by|subscribe|please subscribe|music playing|applause|laughter|silence|blank audio)[.!\s]*$/i;

/**
 * Detects Whisper non-speech hallucinations ("(sad music)", "[BLANK_AUDIO]",
 * "Thank you for watching.", etc.) before wasting an LLM turn.
 */
export const isWhisperHallucination = (raw = "") => {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s) return true;
  if (HALLUCINATION_RE.test(s)) return true;
  const stripped = s.replace(/[\(\[][^\)\]]*[\)\]]/g, " ").replace(/[^a-zA-Z0-9\u0900-\u097F]/g, "");
  return stripped.length < 2;
};

/**
 * Collapses Whisper repetition/tail-loops (repeated consecutive sentences or
 * 3+ word n-grams) and caps length cleanly so local LLM prefill stays fast.
 */
export const dedupeWhisperTranscript = (raw = "", maxChars = 200) => {
  const original = String(raw || "").replace(/\s+/g, " ").trim();
  if (!original) return { text: "", deduped: false };

  let changed = false;

  // 1. Split by sentence boundary and drop consecutive OR non-adjacent repeated phrases
  const parts = original.match(/[^.।?!]+[.।?!]*/g) || [original];
  const kept = [];
  const seenNorms = new Set();
  for (const p of parts) {
    const clean = p.trim();
    if (!clean) continue;
    const norm = clean.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, " ").trim();
    if (norm && norm.length >= 12 && seenNorms.has(norm)) {
      changed = true;
      continue;
    }
    if (norm && kept.length > 0 && norm === kept[kept.length - 1].toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, " ").trim()) {
      changed = true;
      continue;
    }
    if (norm && norm.length >= 12) seenNorms.add(norm);
    kept.push(clean);
  }
  let text = kept.join(" ").trim();

  // 1b. Non-adjacent repeated prefix phrase check (e.g. "A, B? A,")
  const segs = text.split(/(?<=[,.।?!])\s+/).filter(Boolean);
  if (segs.length >= 2) {
    const seenSeg = new Set();
    const outSeg = [];
    for (const seg of segs) {
      const sn = seg.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, " ").trim();
      if (sn.split(" ").length >= 4 && seenSeg.has(sn)) {
        changed = true;
        continue;
      }
      if (sn.split(" ").length >= 4) seenSeg.add(sn);
      outSeg.push(seg);
    }
    text = outSeg.join(" ").trim();
  }

  // 2. Collapse consecutive repeated n-grams (n = 8 down to 3 words, sliding window)
  let words = text.split(/\s+/).filter(Boolean);
  for (let n = 8; n >= 3; n -= 1) {
    if (words.length < n * 2) continue;
    const out = [];
    let i = 0;
    while (i < words.length) {
      if (i + n * 2 <= words.length) {
        const chunkNorm = words.slice(i, i + n).join(" ").toLowerCase().replace(/[^a-z0-9\u0900-\u097F ]+/g, "");
        let j = i + n;
        let matched = false;
        while (j + n <= words.length) {
          const nextNorm = words.slice(j, j + n).join(" ").toLowerCase().replace(/[^a-z0-9\u0900-\u097F ]+/g, "");
          if (chunkNorm && nextNorm === chunkNorm) {
            matched = true;
            changed = true;
            j += n;
          } else {
            break;
          }
        }
        if (matched) {
          out.push(...words.slice(i, i + n));
          i = j;
          continue;
        }
      }
      out.push(words[i]);
      i += 1;
    }
    words = out;
  }
  text = words.join(" ").trim();

  // 3. Soft length cap on word boundary
  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const sp = cut.lastIndexOf(" ");
    text = (sp > Math.round(maxChars * 0.6) ? cut.slice(0, sp) : cut).trim();
    changed = true;
  }

  return { text, deduped: changed };
};
