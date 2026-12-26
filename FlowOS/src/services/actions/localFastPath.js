const DEDUPE_COOLDOWN_MS = 900;
let lastKey = "";
let lastAt = 0;

const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const parsePercent = (text) => {
  const m = text.match(/\b(\d{1,3})\s*(?:%|percent|pratishat)?\b/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};

const shouldAccept = (key) => {
  const now = Date.now();
  if (key === lastKey && now - lastAt < DEDUPE_COOLDOWN_MS) {
    return false;
  }
  lastKey = key;
  lastAt = now;
  return true;
};

/**
 * Matches unambiguous, high-frequency Scroll, Volume, and Brightness phrases locally.
 * Returns a normalized action object for actionExecutor.js, or null to let Gemini handle it.
 */
export const matchLocalFastPath = (transcript) => {
  const t = norm(transcript);
  if (!t || t.length > 48) return null;

  // Reject compound/app-specific commands so Gemini handles them accurately
  if (/\b(open|khol|whatsapp|telegram|youtube|playstore|play store|install|download|alarm|call|send|bhej)\b/.test(t)) {
    return null;
  }

  let candidate = null;
  let dedupeKey = "";

  // --- SCROLL ---
  if (/^(?:scroll\s+to\s+top|scroll\s+top|go\s+to\s+top|top)$/.test(t) || /^(?:bilkul\s+upar|sabse\s+upar)$/.test(t)) {
    candidate = { type: "SCROLL", payload: { direction: "top" } };
    dedupeKey = "SCROLL:top";
  } else if (/^(?:scroll\s+to\s+bottom|scroll\s+bottom|go\s+to\s+bottom|bottom)$/.test(t) || /^(?:bilkul\s+neeche|sabse\s+neeche)$/.test(t)) {
    candidate = { type: "SCROLL", payload: { direction: "bottom" } };
    dedupeKey = "SCROLL:bottom";
  } else if (/^(?:scroll\s+left|left\s+scroll)$/.test(t) || /^(?:baaye|left)\s+scroll$/.test(t)) {
    candidate = { type: "SCROLL", payload: { direction: "left" } };
    dedupeKey = "SCROLL:left";
  } else if (/^(?:scroll\s+right|right\s+scroll)$/.test(t) || /^(?:daaye|right)\s+scroll$/.test(t)) {
    candidate = { type: "SCROLL", payload: { direction: "right" } };
    dedupeKey = "SCROLL:right";
  } else if (/^(?:scroll\s+up|up\s+scroll|upar\s+scroll(?:\s+karo?)?|scroll\s+upar(?:\s+karo?)?|upar\s+karo)$/.test(t)) {
    candidate = { type: "SCROLL", payload: { direction: "up" } };
    dedupeKey = "SCROLL:up";
  } else if (/^(?:scroll\s+down|down\s+scroll|neeche\s+scroll(?:\s+karo?)?|niche\s+scroll(?:\s+karo?)?|scroll\s+neeche(?:\s+karo?)?|neeche\s+karo|niche\s+karo)$/.test(t)) {
    candidate = { type: "SCROLL", payload: { direction: "down" } };
    dedupeKey = "SCROLL:down";
  }

  // --- VOLUME ---
  else if (/^(?:mute|volume\s+mute|mute\s+volume|awaz\s+band(?:\s+karo?)?|aawaz\s+band(?:\s+karo?)?)$/.test(t)) {
    candidate = { type: "SYSTEM_ACTION", payload: { action: "VOLUME_MUTE" } };
    dedupeKey = "VOLUME:MUTE";
  } else if (/\b(?:volume|awaz|aawaz)\b/.test(t) && /\b(?:set|to|pe|par)\b/.test(t) && parsePercent(t) !== null) {
    const pct = parsePercent(t);
    candidate = { type: "SYSTEM_ACTION", payload: { action: "VOLUME_SET", percent: pct } };
    dedupeKey = `VOLUME:SET:${pct}`;
  } else if (/^(?:volume\s+up|increase\s+volume|turn\s+up(?:\s+the)?\s+volume|(?:awaz|aawaz)\s+badh(?:a|ao|a\s+do|a\s+de|e)?|volume\s+badh(?:a|ao|a\s+do|a\s+de|e)?)$/.test(t)) {
    candidate = { type: "SYSTEM_ACTION", payload: { action: "VOLUME_UP" } };
    dedupeKey = "VOLUME:UP";
  } else if (/^(?:volume\s+down|decrease\s+volume|turn\s+down(?:\s+the)?\s+volume|lower\s+volume|(?:volume|awaz|aawaz)\s+kam(?:\s+kar(?:\s+do|\s+de|o)?)?)$/.test(t)) {
    candidate = { type: "SYSTEM_ACTION", payload: { action: "VOLUME_DOWN" } };
    dedupeKey = "VOLUME:DOWN";
  }

  // --- BRIGHTNESS ---
  else if (/\bbrightness\b/.test(t) && /\b(?:set|to|pe|par)\b/.test(t) && parsePercent(t) !== null) {
    const pct = parsePercent(t);
    candidate = { type: "SYSTEM_ACTION", payload: { action: "BRIGHTNESS_SET", percent: pct } };
    dedupeKey = `BRIGHTNESS:SET:${pct}`;
  } else if (/^(?:brightness\s+up|increase\s+brightness|brightness\s+(?:badha(?:o|\s+do|\s+de)?|tej(?:\s+kar(?:\s+do|\s+de|o)?)?|zyada(?:\s+kar(?:\s+do|\s+de|o)?)?))$/.test(t)) {
    candidate = { type: "SYSTEM_ACTION", payload: { action: "BRIGHTNESS_UP" } };
    dedupeKey = "BRIGHTNESS:UP";
  } else if (/^(?:brightness\s+down|decrease\s+brightness|lower\s+brightness|brightness\s+kam(?:\s+kar(?:\s+do|\s+de|o)?)?)$/.test(t)) {
    candidate = { type: "SYSTEM_ACTION", payload: { action: "BRIGHTNESS_DOWN" } };
    dedupeKey = "BRIGHTNESS:DOWN";
  }

  if (!candidate) return null;
  if (!shouldAccept(dedupeKey)) {
    return null;
  }
  return candidate;
};
