/**
 * Deterministic tool + RAG grounding payload builder (pure JS, zero LLM/FS/RN deps).
 * - Pure device-state queries -> mode: "direct" (bypass LLM completely)
 * - Compound / memory recall queries -> mode: "compose" (compact [FACTS: ...] block + fallback directReply)
 * - Unrelated chat -> mode: "none"
 */
import { pruneExpiredClaims } from "./claimExtractor";

const BATTERY_RE = /\b(?:battery|charge|charging|charger|plugged|percent|%)\b|बैटरी|चार्ज/i;
const CHARGING_RE = /\b(?:charging|plugged|charger\s+connected)\b|चार्जिंग/i;
const AUDIO_ROUTE_RE = /\b(?:audio|earbuds?|buds|bluetooth|headphone|headphones|speaker|mic\s+source|kahan\s+se\s+aa\s+raha)\b|ईयरबड्स|ऑडियो|ब्लूटूथ/i;
const TIME_RE = /\b(?:what\s+time|time\s+kya|kitne\s+baje|kya\s+time|current\s+time|samay)\b|कितने\s+बजे|समय/i;
const DATE_RE = /\b(?:what\s+date|today'?s?\s+date|aaj\s+ki\s+date|tarikh)\b|तारीख/i;
const MEMORY_RE = /\b(?:kab\s+hai|when\s+is|what\s+plan|mera|meri|mere|my|remember|yaad|schedule|plan|exam|test|paper|gym|workout|movie|film|meeting|class|assignment|promise)\b|कब\s+है|याद|प्लान/i;

const QUERY_SYNONYMS = {
  exam: ["exam", "test", "paper", "quiz", "viva"],
  test: ["exam", "test", "paper"],
  gym: ["gym", "workout", "exercise"],
  movie: ["movie", "film", "cinema"],
  meeting: ["meeting", "call", "sync", "appointment"],
  class: ["class", "lecture", "college"],
  assignment: ["assignment", "homework", "project", "deadline"],
};

const QUERY_STOP = new Set([
  "the", "and", "aur", "hai", "hain", "kab", "kya", "kitni", "kitna", "mera", "meri",
  "mere", "phone", "ki", "ka", "ke", "when", "what", "where", "how", "is", "are",
  "battery", "charge", "charging", "time", "date", "my", "please", "batao", "tell",
]);

const expandQueryTokens = (lower) => {
  const base = lower
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !QUERY_STOP.has(w));
  const out = new Set(base);
  for (const t of base) {
    const syns = QUERY_SYNONYMS[t];
    if (syns) syns.forEach((s) => out.add(s));
  }
  return Array.from(out);
};

const formatLocalTime = (nowMs) => {
  const d = new Date(nowMs);
  const h24 = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${m} ${period}`;
};

const formatLocalDate = (nowMs) => {
  const d = new Date(nowMs);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

const findMatchingClaimsAndAmbient = (tokens, activeClaims, ambientItems, nowMs) => {
  if (!tokens.length) return { usedClaims: [], snippets: [] };
  const validClaims = pruneExpiredClaims(activeClaims, nowMs);
  const scoredClaims = [];
  for (const c of validClaims) {
    const hay = `${c.subject || ""} ${(c.rawKeywords || []).join(" ")} ${c.rawText || ""}`.toLowerCase();
    let hits = 0;
    for (const t of tokens) if (hay.includes(t)) hits += 1;
    if (hits > 0) scoredClaims.push({ c, hits, ts: Number(c.ts) || 0 });
  }
  scoredClaims.sort((a, b) => b.hits - a.hits || b.ts - a.ts);
  const usedClaims = scoredClaims.slice(0, 2).map((s) => s.c);

  const snippets = usedClaims.map((c) => {
    const when = [c.targetDate, c.dayPart, c.hour24 !== null && c.hour24 !== undefined ? `${c.hour24}:00` : null].filter(Boolean).join(" ");
    return when ? `${c.rawText} [${when}]` : c.rawText;
  });

  if (snippets.length < 2 && Array.isArray(ambientItems)) {
    for (const item of ambientItems) {
      const txt = String(item?.text || item || "").trim();
      if (!txt) continue;
      const lowerTxt = txt.toLowerCase();
      if (tokens.some((t) => lowerTxt.includes(t)) && !snippets.some((s) => s.includes(txt))) {
        snippets.push(txt.slice(0, 120));
        if (snippets.length >= 2) break;
      }
    }
  }
  return { usedClaims, snippets };
};

const formatAudioRouteLabel = (route) => {
  const r = String(route || "").toLowerCase();
  if (r === "buds" || r === "bluetooth") return "Bluetooth earbuds";
  if (r === "wired" || r === "headset") return "wired headset";
  return "phone speaker/mic";
};

/**
 * Builds verified tool + RAG grounding for direct fast-path bypass or LLM composition.
 */
export const composeGroundedContext = ({
  queryText = "",
  batteryInfo = null,
  audioRoute = null,
  nowMs = Date.now(),
  ambientItems = [],
  activeClaims = [],
} = {}) => {
  const q = String(queryText || "").trim();
  if (!q) return { mode: "none", directReply: null, facts: {}, factsBlock: "", usedClaims: [] };
  const lower = q.toLowerCase();

  const wantsBattery = BATTERY_RE.test(lower);
  const wantsCharging = CHARGING_RE.test(lower);
  const wantsAudio = AUDIO_ROUTE_RE.test(lower);
  const wantsTime = TIME_RE.test(lower);
  const wantsDate = DATE_RE.test(lower);
  const wantsMemory = MEMORY_RE.test(lower);

  const hasBat = batteryInfo && typeof batteryInfo.level === "number" && batteryInfo.level >= 0;
  const batteryPct = hasBat ? Math.round(batteryInfo.level) : null;
  const isCharging = hasBat ? Boolean(batteryInfo.isCharging) : null;

  const qTokens = wantsMemory ? expandQueryTokens(lower) : [];
  const { usedClaims, snippets } = wantsMemory
    ? findMatchingClaimsAndAmbient(qTokens, activeClaims, ambientItems, nowMs)
    : { usedClaims: [], snippets: [] };

  const deviceHits = [wantsBattery || wantsCharging, wantsAudio, wantsTime, wantsDate].filter(Boolean).length;
  const hasMemoryHit = snippets.length > 0;

  if (!deviceHits && !hasMemoryHit) {
    return { mode: "none", directReply: null, facts: {}, factsBlock: "", usedClaims: [] };
  }

  const facts = {};
  const parts = [];
  const blockEntries = [];

  if (wantsBattery || wantsCharging) {
    if (batteryPct !== null) {
      facts.batteryPct = batteryPct;
      facts.isCharging = isCharging;
      const chargeLabel = isCharging ? "charging" : "not charging";
      parts.push(`Battery is ${batteryPct}% (${chargeLabel}).`);
      blockEntries.push(`battery=${batteryPct}% (${chargeLabel})`);
    } else {
      facts.batteryPct = null;
      parts.push("Battery status isn't available right now.");
      blockEntries.push("battery=unavailable");
    }
  }
  if (wantsAudio) {
    const label = formatAudioRouteLabel(audioRoute);
    facts.audioRoute = audioRoute || "phone";
    parts.push(`Audio is using ${label}.`);
    blockEntries.push(`audio=${label}`);
  }
  if (wantsTime) {
    const tStr = formatLocalTime(nowMs);
    facts.localTimeStr = tStr;
    parts.push(`It is ${tStr}.`);
    blockEntries.push(`time=${tStr}`);
  }
  if (wantsDate) {
    const dStr = formatLocalDate(nowMs);
    facts.localDateStr = dStr;
    parts.push(`Today is ${dStr}.`);
    blockEntries.push(`date=${dStr}`);
  }
  if (hasMemoryHit) {
    facts.memorySnippets = snippets;
    parts.push(usedClaims[0]?.rawText || snippets[0]);
    blockEntries.push(`memory="${snippets.join(" | ").slice(0, 140)}"`);
  }

  const directReply = parts.join(" ").replace(/\s+/g, " ").trim();
  const factsBlock = `[FACTS: ${blockEntries.join("; ")}]`;

  // Pure single-domain device query (no memory recall / compound need) -> bypass LLM!
  if (deviceHits === 1 && !hasMemoryHit && !wantsMemory) {
    return { mode: "direct", directReply, facts, factsBlock, usedClaims: [] };
  }

  return { mode: "compose", directReply, facts, factsBlock, usedClaims };
};
