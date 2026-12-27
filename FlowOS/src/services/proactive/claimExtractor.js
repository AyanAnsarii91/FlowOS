/**
 * Deterministic English + Roman Hinglish claim extractor (pure JS, zero LLM/RN deps).
 * Extracts future/present commitments, plans, facts, and negations while rejecting
 * casual chatter and past-tense "kal" / "yesterday" recollections.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const PAST_TENSE_RE = /\b(?:yesterday|last\s+(?:night|week|month)|went|attended|completed|finished|already\s+(?:did|went|done)|pehle|pichle)\b|\bkal\b.*\b(?:tha|thi|the|gaya|gayi|gaye|hua|hui|hue|kiya|kar\s+liya|de\s+diya|dekha|mila|aaya|aayi)\b/i;

const GREETING_ONLY_RE = /^(?:hi|hello|hey|namaste|ok|okay|hmm+|acha|achha|theek|thik|haan|ha|han|yes|no|bye|thanks|thank\s+you|cool|nice|good\s+(?:morning|afternoon|evening|night)|hello\s+bhai|hi\s+bhai)[.!?\s]*$/i;

const CHATTER_RE = /^(?:nice\s+weather|good\s+weather|weather\s+is\s+nice|accha\s+mausam|bahut\s+garmi|bahut\s+thand|how\s+are\s+you|kaise\s+ho|kya\s+haal|what'?s\s+up)[.!?\s]*$/i;

const NEGATE_RE = /\b(?:nahi|nhi|nahin|not|never|cancel(?:led|ed)?|skip(?:ped|ping)?|won'?t|can'?t|don'?t|mat|postpone(?:d)?|drop(?:ped|ping)?|miss(?:ing)?|nahi\s+jaunga|nahi\s+jaungi)\b/i;

const PROMISE_RE = /\b(?:pakka|definitely|promise|swear|for\s+sure|zaroor|jarur|must|certainly|i'?ll|i\s+will|jaunga|jaungi|karunga|karungi|aaunga|aunga|aaungi)\b/i;

const PLAN_RE = /\b(?:plan|planning|going|gonna|schedule(?:d)?|have\s+a|have\s+an|has\s+a|hai|chalenge|chalte|jaana|jana|attend|meet|watch|go\s+to|baje|at\s+\d)\b/i;

const SUBJECT_SYNONYMS = [
  { key: "exam", re: /\b(?:exam|exams|test|paper|quiz|viva|midterm|final|pariksha)\b/i },
  { key: "assignment", re: /\b(?:assignment|homework|project|submission|submit|deadline|report)\b/i },
  { key: "interview", re: /\b(?:interview)\b/i },
  { key: "meeting", re: /\b(?:meeting|sync|standup|appointment)\b/i },
  { key: "class", re: /\b(?:class|lecture|college|school|tuition|coaching|lab)\b/i },
  { key: "gym", re: /\b(?:gym|workout|exercise|fitness|training)\b/i },
  { key: "movie", re: /\b(?:movie|film|cinema|theater|theatre)\b/i },
  { key: "party", re: /\b(?:party|celebration|birthday)\b/i },
  { key: "trip", re: /\b(?:trip|travel|flight|train|outing|picnic)\b/i },
  { key: "game", re: /\b(?:game|cricket|football|match|gaming)\b/i },
  { key: "hangout", re: /\b(?:hangout|hang\s+out|dinner|lunch|coffee|chai)\b/i },
  { key: "sleep", re: /\b(?:sleep|sona|so\s+ja|nap)\b/i },
  { key: "charge", re: /\b(?:charge|charger|charging|battery)\b/i },
];

const STOP_KEYWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "have", "has", "will",
  "going", "today", "tomorrow", "tonight", "morning", "afternoon", "evening",
  "night", "aaj", "kal", "parso", "subah", "dopahar", "shaam", "sham", "raat",
  "ko", "ke", "ki", "ka", "hai", "hain", "mein", "me", "par", "pe", "baje",
  "nahi", "nhi", "nahin", "not", "pakka", "jaunga", "jaungi", "chalenge", "chalte",
  "mera", "meri", "mere", "hum", "main", "mai", "to", "at", "on", "in", "am", "pm",
]);

const pad2 = (n) => String(n).padStart(2, "0");

export const formatLocalDateYmd = (msOrDate) => {
  const d = msOrDate instanceof Date ? msOrDate : new Date(Number(msOrDate) || Date.now());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const addLocalDays = (nowMs, days) => {
  const d = new Date(nowMs);
  d.setHours(12, 0, 0, 0); // noon avoids DST edge shifts
  d.setDate(d.getDate() + days);
  return formatLocalDateYmd(d);
};

const resolveDayPart = (lower) => {
  if (/\b(?:subah|morning)\b/.test(lower)) return "morning";
  if (/\b(?:dopahar|afternoon|noon)\b/.test(lower)) return "afternoon";
  if (/\b(?:shaam|sham|evening)\b/.test(lower)) return "evening";
  if (/\b(?:raat|tonight|night)\b/.test(lower)) return "night";
  return null;
};

const resolveTargetDate = (lower, nowMs) => {
  if (/\b(?:day\s+after\s+tomorrow|parso)\b/.test(lower)) return addLocalDays(nowMs, 2);
  if (/\b(?:tomorrow|kal)\b/.test(lower)) return addLocalDays(nowMs, 1);
  if (/\b(?:today|aaj|tonight)\b/.test(lower)) return formatLocalDateYmd(nowMs);
  return null;
};

const resolveHour24 = (lower, dayPart) => {
  const ampm = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (ampm) {
    let h = Number(ampm[1]);
    if (h >= 1 && h <= 12) {
      if (ampm[3] === "pm" && h < 12) h += 12;
      if (ampm[3] === "am" && h === 12) h = 0;
      return h;
    }
  }
  const baje = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*baje\b/);
  if (baje) {
    let h = Number(baje[1]);
    if (h >= 0 && h <= 23) {
      if (h >= 1 && h <= 11 && (dayPart === "evening" || dayPart === "night" || dayPart === "afternoon")) {
        if (dayPart === "afternoon" && h >= 1 && h <= 5) h += 12;
        else if (dayPart === "evening" || dayPart === "night") h += 12;
      } else if (dayPart === "morning" && h === 12) {
        h = 0;
      }
      return h;
    }
  }
  const at24 = lower.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/);
  if (at24) {
    let h = Number(at24[1]);
    if (h >= 0 && h <= 23) {
      if (h >= 1 && h <= 11 && (dayPart === "evening" || dayPart === "night")) h += 12;
      return h;
    }
  }
  return null;
};

const resolveSubject = (lower) => {
  for (const entry of SUBJECT_SYNONYMS) {
    if (entry.re.test(lower)) return entry.key;
  }
  return null;
};

const extractKeywords = (lower) => {
  const tokens = lower
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP_KEYWORDS.has(w));
  return Array.from(new Set(tokens)).slice(0, 8);
};

const makeClaimId = (ts, subject, targetDate, polarity) => {
  const tag = `${subject || "misc"}_${targetDate || "any"}_${polarity}`;
  const rand = Math.floor((ts % 100000) * 13 + tag.length * 37).toString(36);
  return `clm_${ts}_${rand}`;
};

export const computeExpiresAt = (targetDate, dayPart = null, nowMs = Date.now()) => {
  if (targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    const [y, m, d] = targetDate.split("-").map(Number);
    const end = new Date(y, m - 1, d, 23, 59, 59, 999);
    if (dayPart === "night") end.setDate(end.getDate() + 1);
    return end.getTime();
  }
  return nowMs + 48 * 60 * 60 * 1000;
};

export const pruneExpiredClaims = (claims = [], nowMs = Date.now()) =>
  (Array.isArray(claims) ? claims : []).filter(
    (c) => c && typeof c === "object" && Number(c.expiresAt) > nowMs
  );

/**
 * Extracts a structured claim from an English or Roman Hinglish utterance.
 * Returns null for greetings, low-information chatter, or past-tense recollections.
 */
export const extractClaim = (text = "", { nowMs = Date.now(), source = "ambient" } = {}) => {
  const rawText = String(text || "").replace(/\s+/g, " ").trim();
  if (rawText.length < 4) return null;
  const lower = rawText.toLowerCase();

  if (GREETING_ONLY_RE.test(lower) || CHATTER_RE.test(lower)) return null;
  if (PAST_TENSE_RE.test(lower)) return null;

  const subject = resolveSubject(lower);
  const rawKeywords = extractKeywords(lower);
  const dayPart = resolveDayPart(lower);
  const targetDate = resolveTargetDate(lower, nowMs);
  const hour24 = resolveHour24(lower, dayPart);
  const isNegate = NEGATE_RE.test(lower);
  const isPromise = !isNegate && PROMISE_RE.test(lower);
  const isPlan = !isNegate && (PLAN_RE.test(lower) || Boolean(targetDate && (dayPart || hour24 !== null)));

  // Require at least a recognized subject OR an explicit commitment/plan with meaningful keywords
  if (!subject && !isPromise && !(isPlan && targetDate && rawKeywords.length >= 1)) {
    return null;
  }
  // Ignore vague mentions like "battery" alone without a fact/negation/plan
  if (subject === "charge" && !isNegate && !isPromise && !targetDate && rawKeywords.length < 2) {
    return null;
  }

  const polarity = isNegate ? "negate" : "affirm";
  const kind = isNegate ? "negation" : isPromise ? "promise" : isPlan ? "plan" : "fact";

  let confidence = 0.55;
  if (subject) confidence += 0.15;
  if (targetDate) confidence += 0.1;
  if (dayPart || hour24 !== null) confidence += 0.08;
  if (isPromise || isNegate) confidence += 0.1;
  confidence = Number(Math.min(0.98, confidence).toFixed(2));

  return {
    id: makeClaimId(nowMs, subject, targetDate, polarity),
    subject: subject || rawKeywords[0] || "general",
    rawKeywords,
    polarity,
    kind,
    targetDate,
    dayPart,
    hour24,
    expiresAt: computeExpiresAt(targetDate, dayPart, nowMs),
    confidence,
    rawText: rawText.slice(0, 220),
    ts: nowMs,
    source,
  };
};
