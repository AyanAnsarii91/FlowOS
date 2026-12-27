/**
 * Smart Hinglish Script Splitter.
 * Splits mixed Devanagari + Latin replies into sequential voice chunks
 * while merging tiny isolated tokens/punctuation into neighbors so
 * Hindi <-> English voice switching sounds smooth, never jarring.
 */
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const LATIN_RE = /[A-Za-z]/;
const MIN_STANDALONE_CHARS = 3;

const classifyToken = (tok) => {
  const hasDev = DEVANAGARI_RE.test(tok);
  const hasLat = LATIN_RE.test(tok);
  if (hasDev && !hasLat) return "hi";
  if (hasLat && !hasDev) return "en";
  return "neutral";
};

/**
 * Returns [{ lang: "hi" | "en", text: string }, ...] merged cleanly.
 */
export const splitHinglishSegments = (rawText = "", defaultLang = "hi") => {
  const cleaned = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const tokens = cleaned.split(" ").filter(Boolean);
  const raw = [];

  for (const tok of tokens) {
    const kind = classifyToken(tok);
    const prev = raw[raw.length - 1];
    if (kind === "neutral") {
      if (prev) prev.text += ` ${tok}`;
      else raw.push({ lang: defaultLang, text: tok });
      continue;
    }
    if (prev && prev.lang === kind) {
      prev.text += ` ${tok}`;
    } else {
      raw.push({ lang: kind, text: tok });
    }
  }

  // Merge isolated tiny Latin/Devanagari tokens (e.g. "OK", "ji", "a") into adjacent chunk
  const merged = [];
  for (let i = 0; i < raw.length; i += 1) {
    const seg = raw[i];
    const alphaLen = seg.text.replace(/[^A-Za-z\u0900-\u097F]/g, "").length;
    if (alphaLen < MIN_STANDALONE_CHARS && merged.length > 0) {
      merged[merged.length - 1].text += ` ${seg.text}`;
      continue;
    }
    if (merged.length > 0 && merged[merged.length - 1].lang === seg.lang) {
      merged[merged.length - 1].text += ` ${seg.text}`;
    } else {
      merged.push({ ...seg });
    }
  }

  // Final cleanup: if first chunk was tiny neutral/alpha, merge into second
  if (merged.length > 1) {
    const firstLen = merged[0].text.replace(/[^A-Za-z\u0900-\u097F]/g, "").length;
    if (firstLen < MIN_STANDALONE_CHARS) {
      merged[1].text = `${merged[0].text} ${merged[1].text}`;
      merged.shift();
    }
  }

  return merged.map((s) => ({ lang: s.lang, text: s.text.trim() })).filter((s) => s.text.length > 0);
};
