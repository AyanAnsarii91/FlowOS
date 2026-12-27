/**
 * Selective Ambient Context -> Local RAG Ring Buffer + Batched /api/memory Sync.
 * Privacy-first: scrubs OTPs/passwords/PINs/cards/Aadhaar/PAN BEFORE keeping anything.
 * Zero LLM calls per utterance! Uses exact MemoryChunk schema:
 * { text, speaker: "owner", type: "plan" | "preference" | "note", sessionId: "ambient_context" }
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveMemory } from "../ai/apiClient";
import { extractClaim, pruneExpiredClaims } from "../proactive/claimExtractor";
import { detectContradiction } from "../proactive/contradictionEngine";

const STORAGE_KEY = "flowos_ambient_memory_buf_v1";
const CLAIMS_KEY = "flowos_active_claims_v1";
const MAX_ITEMS = 40;
const TTL_MS = 48 * 60 * 60 * 1000; // 48 hours
const SYNC_BATCH_SIZE = 4;
const SYNC_DEBOUNCE_MS = 50000; // ~50s

const SENSITIVE_RE = /\b(?:otp|pin|cvv|cvc|password|passwd|passcode|secret|aadhaar|aadhar|pan\s*card|bank\s*account|ifsc|upi\s*pin|debit\s*card|credit\s*card|one\s*time\s*password|account\s*(?:no|num|number)|a\/c\s*(?:no|num)?)\b|ओटीपी|पासवर्ड|पिन|आधार/i;
const DIGIT_SECRET_RE = /(?:\b\d{4}[\s-]?\d{4}[\s-]?\d{4}(?:[\s-]?\d{4})?\b|\b\d{6}\b(?=\s*(?:is|hai|code|otp)?)|\b(?:account|a\/c|acc)\s*(?:no|num|number)?\s*[:#-]?\s*\d{4,}\b)/i;
const EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;
const UPI_RE = /\b[a-z0-9._-]{2,}@(?:okaxis|okhdfcbank|okicici|oksbi|ybl|paytm|upi|ibl|axl|apl)\b/i;
const PAN_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;

const TASK_SIGNAL_RE = /\b(?:remind|reminder|deadline|submit|assignment|homework|exam|test|project|deploy|finish|complete|buy|pick\s*up|call|meeting|schedule|todo|task|pay|bill|yaad|karna\s*hai|dena\s*hai|bhejna\s*hai|milna\s*hai|jana\s*hai|pakka|jaunga|nahi\s+jaunga)\b|याद|करना\s*है|मीटिंग|एग्जाम|परीक्षा|प्रोजेक्ट|असाइनमेंट/i;
const EVENT_SIGNAL_RE = /\b(?:tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|kal|parso|aaj|subah|shaam|morning|evening|afternoon|\d{1,2}\s*(?:am|pm|baje))\b|कल|परसों|सुबह|शाम|बजे/i;
const PREF_SIGNAL_RE = /\b(?:i\s+like|i\s+love|i\s+prefer|i\s+hate|my\s+favorite|mera\s+favorite|pasand\s+hai|nahi\s+pasand)\b|पसंद/i;
const FACT_SIGNAL_RE = /\b(?:decide|decided|plan|planning|remember|important|address|room|building|doctor|train|flight|class|college|office)\b|ज़रूरी|जरूरी|प्लान|ऑफिस|कॉलेज/i;
const CHATTER_ONLY_RE = /^(?:haan|ha|han|ok|okay|theek|thik|bhai|achha|acha|hello|hi|hey|hmm+|uh+|bye|good|nice|cool|yes|no|nahi|sure|thanks|thank you|hmm|arre|oye)[.\s,!]*$/i;

const STOP_WORDS = new Set(["the", "and", "for", "with", "that", "this", "from", "have", "your", "hai", "hain", "mein", "aur", "kya", "ko", "se", "ka", "ki", "ke", "mera", "meri", "mere", "kab", "nahi"]);
const SYNONYM_MAP = {
  kal: "tomorrow", aaj: "today", parso: "dayafter",
  paper: "exam", test: "exam", workout: "gym", film: "movie",
};

let bufferCache = null;
let claimsCache = [];
let cooldownMap = {};
let syncTimer = null;
let syncing = false;

/** Maps internal ambient kind -> strict backend MemoryChunk.type enum. */
const mapKindToMemoryType = (kind) => {
  if (kind === "task" || kind === "event") return "plan";
  if (kind === "preference") return "preference";
  return "note";
};

export const containsSensitiveData = (raw = "") => {
  const s = String(raw || "");
  if (!s) return false;
  return SENSITIVE_RE.test(s) || DIGIT_SECRET_RE.test(s) || EMAIL_RE.test(s) || UPI_RE.test(s) || PAN_RE.test(s) || PHONE_RE.test(s);
};

/**
 * Deterministic privacy scrubber + importance scorer.
 * Returns { keep, score, kind, sanitized, reason }.
 */
export const scoreAmbientSnippet = (rawText = "") => {
  const sanitized = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!sanitized) return { keep: false, score: 0, kind: "note", sanitized: "", reason: "empty" };
  if (containsSensitiveData(sanitized)) {
    return { keep: false, score: 0, kind: "note", sanitized: "", reason: "sensitive_blocked" };
  }
  if (CHATTER_ONLY_RE.test(sanitized)) {
    return { keep: false, score: 0, kind: "note", sanitized, reason: "chatter" };
  }

  const words = sanitized.split(/\s+/).filter(Boolean);
  let score = 0;
  let kind = "note";
  if (TASK_SIGNAL_RE.test(sanitized)) { score += 0.5; kind = "task"; }
  if (EVENT_SIGNAL_RE.test(sanitized)) { score += 0.35; if (kind === "note") kind = "event"; }
  if (PREF_SIGNAL_RE.test(sanitized)) { score += 0.45; if (kind === "note") kind = "preference"; }
  if (FACT_SIGNAL_RE.test(sanitized)) { score += 0.35; if (kind === "note") kind = "fact"; }

  if (words.length < 4 && score < 0.5) {
    return { keep: false, score, kind, sanitized, reason: "too_short" };
  }
  if (score >= 0.45) {
    return { keep: true, score: Number(Math.min(1, score).toFixed(2)), kind, sanitized: sanitized.slice(0, 220), reason: "kept" };
  }
  return { keep: false, score: Number(score.toFixed(2)), kind, sanitized, reason: "low_signal" };
};

const pruneBuffer = (items, nowMs = Date.now()) =>
  (Array.isArray(items) ? items : [])
    .filter((it) => it && it.text && nowMs - Number(it.ts || 0) <= TTL_MS)
    .slice(-MAX_ITEMS);

const loadBuffer = async () => {
  if (bufferCache) return bufferCache;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    bufferCache = pruneBuffer(raw ? JSON.parse(raw) : []);
  } catch {
    bufferCache = [];
  }
  return bufferCache;
};

const persistBuffer = async (items) => {
  bufferCache = pruneBuffer(items);
  try { await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(bufferCache)); } catch { /* safe ignore */ }
  return bufferCache;
};

const tokenize = (text = "") =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .map((w) => SYNONYM_MAP[w] || w);

export const getActiveClaimsSync = (nowMs = Date.now()) => {
  claimsCache = pruneExpiredClaims(claimsCache, nowMs);
  return claimsCache.slice();
};

export const getAmbientItemsSync = () => (Array.isArray(bufferCache) ? bufferCache.slice() : []);

const loadClaims = async () => {
  if (claimsCache.length) return getActiveClaimsSync();
  try {
    const raw = await AsyncStorage.getItem(CLAIMS_KEY);
    claimsCache = pruneExpiredClaims(raw ? JSON.parse(raw) : [], Date.now());
  } catch {
    claimsCache = [];
  }
  return claimsCache;
};

const saveClaims = async (list) => {
  claimsCache = pruneExpiredClaims(list, Date.now()).slice(-30);
  try { await AsyncStorage.setItem(CLAIMS_KEY, JSON.stringify(claimsCache)); } catch { /* safe ignore */ }
};

export const recordAmbientCandidate = async (text, { enabled = true, canSyncOnline = false, mode = "offline" } = {}) => {
  if (!enabled) return { kept: false, reason: "disabled" };
  // Online standby transcripts are saved server-side by liveVoiceWs.js — prevent double-save!
  if (mode === "online") return { kept: false, reason: "online_handled_server_side" };

  // Privacy check BEFORE claim extraction (never extract from OTP/UPI/email/account!)
  if (containsSensitiveData(text)) {
    return { kept: false, reason: "sensitive_blocked", score: 0 };
  }

  // Run deterministic Phase A claim extraction (catches negations like "aaj gym nahi jaunga"!)
  const nowMs = Date.now();
  const claim = extractClaim(text, { nowMs, source: "ambient" });
  let conflict = null;
  if (claim && claim.confidence >= 0.65) {
    const existingClaims = await loadClaims();
    conflict = detectContradiction(claim, existingClaims, { nowMs, cooldownMap });
    if (conflict) {
      cooldownMap = { ...cooldownMap, [conflict.pairKey]: nowMs };
      console.log(`[proactive:conflict] type=${conflict.type} conf=${conflict.confidence} key=${conflict.pairKey}`);
    }
    await saveClaims([...existingClaims, claim]);
  }

  const verdict = scoreAmbientSnippet(text);
  // Allow structured claims (including short negations) to bypass low_signal drop!
  if (!verdict.keep && !(claim && claim.confidence >= 0.65)) {
    if (typeof __DEV__ !== "undefined" && __DEV__) {
      console.log(`[ambient:rag] dropped=true reason=${verdict.reason} score=${verdict.score} chars=${String(text || "").length}`);
    }
    return { kept: false, reason: verdict.reason, score: verdict.score, claim: claim || null, conflict };
  }
  const effectiveText = verdict.keep ? verdict.sanitized : claim.rawText;
  const effectiveKind = verdict.keep ? verdict.kind : (claim.kind === "promise" ? "task" : claim.kind);
  const effectiveScore = verdict.keep ? verdict.score : claim.confidence;

  const items = await loadBuffer();
  const normKey = effectiveText.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, " ").trim();
  const dup = items.some((it) => it.normKey === normKey && Date.now() - it.ts < 6 * 60 * 60 * 1000);
  if (dup) return { kept: false, reason: "duplicate", score: effectiveScore, claim: claim || null, conflict };

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text: effectiveText,
    normKey,
    kind: effectiveKind,
    score: effectiveScore,
    ts: Date.now(),
    synced: false,
    mode,
  };
  await persistBuffer([...items, entry]);

  const unsyncedCount = (bufferCache || []).filter((x) => !x.synced).length;
  console.log(`[ambient:rag] kept=true kind=${entry.kind} score=${entry.score} queued=${unsyncedCount} synced=0`);

  if (canSyncOnline) {
    if (unsyncedCount >= SYNC_BATCH_SIZE) {
      flushAmbientMemorySync().catch(() => {});
    } else if (!syncTimer) {
      syncTimer = setTimeout(() => {
        syncTimer = null;
        flushAmbientMemorySync().catch(() => {});
      }, SYNC_DEBOUNCE_MS);
    }
  }
  return { kept: true, entry, queued: unsyncedCount, claim: claim || null, conflict };
};

/**
 * Pure local ranking helper (unit-testable): retrieves top relevant ambient snippets
 * using keyword overlap + recency + importance score.
 */
export const rankAmbientItems = (items = [], query = "", { maxItems = 3, maxChars = 220, nowMs = Date.now() } = {}) => {
  const valid = pruneBuffer(items, nowMs);
  if (!valid.length) return "";
  const qTokens = tokenize(query);
  const isRecallQuery = /\b(baat|recall|remember|earlier|sun|heard|pending|task|exam|plan|what was|kya tha)\b/i.test(query);

  const scored = valid.map((it) => {
    const docTokens = new Set(tokenize(it.text));
    let overlap = 0;
    for (const qt of qTokens) if (docTokens.has(qt)) overlap += 1;
    const kwScore = qTokens.length ? overlap / qTokens.length : 0;
    const ageHrs = Math.max(0, (nowMs - Number(it.ts || nowMs)) / 3600000);
    const recency = Math.exp((-Math.LN2 * ageHrs) / 24);
    const total = kwScore * 0.65 + (Number(it.score) || 0.5) * 0.25 + recency * 0.1;
    return { it, overlap, total };
  });

  const hits = isRecallQuery ? scored : scored.filter((s) => s.overlap > 0);
  if (!hits.length) return "";
  hits.sort((a, b) => b.total - a.total);

  let out = "";
  for (const h of hits.slice(0, maxItems)) {
    const line = h.it.text;
    if ((out + " | " + line).length > maxChars && out) break;
    out = out ? `${out} | ${line}` : line;
  }
  return out;
};

export const retrieveAmbientContext = async (query, opts = {}) => {
  const items = await loadBuffer();
  return rankAmbientItems(items, query, opts);
};

/** Zero-I/O synchronous lookup from RAM cache for hot STT -> LLM turns. */
export const retrieveAmbientContextSync = (query, opts = {}) => {
  if (!bufferCache || !bufferCache.length) return "";
  return rankAmbientItems(bufferCache, query, opts);
};

export const hydrateAmbientBuffer = async () => {
  await Promise.all([loadBuffer(), loadClaims()]);
  return bufferCache || [];
};

export const getTopPendingAmbientItem = async () => {
  const items = await loadBuffer();
  const tasks = items.filter((i) => i.kind === "task" || i.kind === "event");
  if (!tasks.length) return null;
  tasks.sort((a, b) => b.score - a.score || b.ts - a.ts);
  return tasks[0];
};

export const flushAmbientMemorySync = async () => {
  if (syncing) return 0;
  const items = await loadBuffer();
  const unsynced = items.filter((it) => !it.synced);
  if (!unsynced.length) return 0;

  syncing = true;
  let syncedCount = 0;
  try {
    for (const it of unsynced) {
      await saveMemory({
        text: it.text,
        speaker: "owner",
        type: mapKindToMemoryType(it.kind),
        sessionId: "ambient_context",
      });
      it.synced = true;
      syncedCount += 1;
    }
    await persistBuffer(items);
    if (syncedCount > 0) {
      console.log(`[ambient:rag] synced=${syncedCount} remaining=0`);
    }
  } catch (err) {
    console.warn("[ambient:rag] batch sync deferred:", err?.message || err);
  } finally {
    syncing = false;
  }
  return syncedCount;
};

export const clearAmbientBuffer = async () => {
  if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  bufferCache = [];
  claimsCache = [];
  cooldownMap = {};
  try { await Promise.all([AsyncStorage.removeItem(STORAGE_KEY), AsyncStorage.removeItem(CLAIMS_KEY)]); } catch { /* safe ignore */ }
  console.log("[ambient:rag] buffer & claims cleared");
};

export const getAmbientBufferCount = async () => (await loadBuffer()).length;
