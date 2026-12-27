/**
 * Hybrid session greeting composer:
 * 1. Returns a fresh, one-shot LLM-pre-generated greeting cached in AsyncStorage (0ms boot wait!).
 * 2. Falls back cleanly to a varied, <= 16-word dynamic template only when no valid cache exists.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const RECENT_KEY = "flowos_greeting_recent_v1";
const LLM_CACHE_KEY = "flowos_cached_llm_greeting_v1";
const MAX_RECENT = 6;
export const LLM_GREETING_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const DEVANAGARI_RE = /[\u0900-\u097F]/;

export const isCachedGreetingValid = (entry, { nowMs = Date.now(), maxAgeMs = LLM_GREETING_TTL_MS, language = null } = {}) => {
  if (!entry || typeof entry !== "object") return false;
  const text = String(entry.text || "").trim();
  const ts = Number(entry.ts) || 0;
  if (!text || ts <= 0 || nowMs - ts > maxAgeMs) return false;
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 2 || words > 22) return false;
  if (language === "en" && DEVANAGARI_RE.test(text)) return false;
  return true;
};

export const saveCachedLlmGreeting = async (text, meta = {}) => {
  const cleaned = String(text || "").replace(/[`*_#]+/g, "").replace(/^["']+|["']+$/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 22) return false;
  const entry = {
    text: cleaned,
    ts: Date.now(),
    language: meta.language === "hi" ? "hi" : "en",
    model: String(meta.model || "lfm2.5"),
  };
  try {
    await AsyncStorage.setItem(LLM_CACHE_KEY, JSON.stringify(entry));
    console.log(`[wake:greet] cached next offline LLM greeting words=${words.length} lang=${entry.language}`);
    return true;
  } catch {
    return false;
  }
};

export const hasFreshCachedLlmGreeting = async (language = null) => {
  try {
    const raw = await AsyncStorage.getItem(LLM_CACHE_KEY);
    if (!raw) return false;
    return isCachedGreetingValid(JSON.parse(raw), { language });
  } catch {
    return false;
  }
};

export const consumeCachedLlmGreeting = async (expectedLanguage = null, maxAgeMs = LLM_GREETING_TTL_MS) => {
  try {
    const raw = await AsyncStorage.getItem(LLM_CACHE_KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(LLM_CACHE_KEY); // one-shot consumption prevents repetition
    const parsed = JSON.parse(raw);
    if (!isCachedGreetingValid(parsed, { maxAgeMs, language: expectedLanguage })) return null;
    return { id: "llm_cached", text: String(parsed.text).trim(), source: "llm_cached", model: parsed.model || "local_llm" };
  } catch {
    return null;
  }
};

const getDayPart = (hour = new Date().getHours()) => {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
};

const shortName = (raw) => {
  const s = String(raw || "").trim().split(/\s+/)[0] || "";
  return s.length <= 16 ? s : "";
};

const shortTask = (raw) => {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > 42 ? `${s.slice(0, 39)}…` : s;
};

const buildCandidates = (ctx = {}) => {
  const isHi = ctx.language === "hi";
  const name = shortName(ctx.userName);
  const nameSuffixEn = name ? ` ${name}` : "";
  const nameSuffixHi = name ? ` ${name}` : "";
  const day = getDayPart(ctx.hour);
  const dayEn = day === "night" ? "evening" : day;
  const dayHi = day === "morning" ? "सुप्रभात" : day === "afternoon" ? "शुभ दोपहर" : "नमस्ते";
  const lowBat = typeof ctx.batteryPct === "number" && ctx.batteryPct > 0 && ctx.batteryPct <= 25 && !ctx.isCharging;
  const task = shortTask(ctx.topPendingMemory);
  const modeNoteEn = ctx.mode === "offline" ? "I'm ready offline" : "I'm ready";
  const modeNoteHi = ctx.mode === "offline" ? "मैं ऑफ़लाइन तैयार हूँ" : "मैं तैयार हूँ";

  const list = [];

  if (isHi) {
    if (lowBat) {
      list.push({ id: "hi_bat_1", text: `${dayHi}${nameSuffixHi}, बैटरी ${ctx.batteryPct}% है। क्या जल्दी कोई मदद करूँ?` });
      list.push({ id: "hi_bat_2", text: `बैटरी कम है, ${ctx.batteryPct}%। बताइए${nameSuffixHi}, पहले क्या काम करें?` });
    }
    if (task) {
      list.push({ id: "hi_task_1", text: `${dayHi}${nameSuffixHi}, आपका एक काम बाकी है: ${task}। शुरू करें?` });
      list.push({ id: "hi_task_2", text: `${modeNoteHi}। क्या पहले "${task}" पर बात करें?` });
    }
    list.push({ id: "hi_gen_1", text: `${dayHi}${nameSuffixHi}, ${modeNoteHi}। बताइए आज क्या मदद करूँ?` });
    list.push({ id: "hi_gen_2", text: `नमस्ते${nameSuffixHi}, मैं सुन रहा हूँ। अभी क्या करना है?` });
    list.push({ id: "hi_gen_3", text: `${modeNoteHi}${nameSuffixHi}, कोई काम या सवाल हो तो बोलिए।` });
    list.push({ id: "hi_gen_4", text: `सब तैयार है${nameSuffixHi}। कैसे शुरुआत करें आज?` });
    return list;
  }

  if (lowBat) {
    list.push({ id: "en_bat_1", text: `Good ${dayEn}${nameSuffixEn}, battery is ${ctx.batteryPct}%. Need a quick hand?` });
    list.push({ id: "en_bat_2", text: `Heads up, battery's at ${ctx.batteryPct}%. How can I help first?` });
  }
  if (task) {
    list.push({ id: "en_task_1", text: `Good ${dayEn}${nameSuffixEn}, want help with ${task}?` });
    list.push({ id: "en_task_2", text: `${modeNoteEn}. Shall we tackle ${task} first?` });
  }
  if (ctx.audioSource === "buds") {
    list.push({ id: "en_buds_1", text: `Buds connected${nameSuffixEn}, ${modeNoteEn}. What's on your mind?` });
  }
  list.push({ id: "en_gen_1", text: `Good ${dayEn}${nameSuffixEn}, ${modeNoteEn}. How can I help?` });
  list.push({ id: "en_gen_2", text: `Hey${nameSuffixEn}, I'm listening. What should we do first?` });
  list.push({ id: "en_gen_3", text: `${modeNoteEn}${nameSuffixEn}. Ask anything whenever you're ready.` });
  list.push({ id: "en_gen_4", text: `All set${nameSuffixEn}. What's the plan right now?` });
  list.push({ id: "en_gen_5", text: `Welcome back${nameSuffixEn}. Need anything quick right now?` });
  list.push({ id: "en_gen_6", text: `Good ${dayEn}${nameSuffixEn}, ready whenever you are.` });
  return list;
};

/**
 * Pure selector (unit-testable): avoids recent template IDs to prevent repetition.
 */
export const pickFreshGreeting = (ctx = {}, recentIds = []) => {
  const candidates = buildCandidates(ctx);
  const recentSet = new Set(Array.isArray(recentIds) ? recentIds : []);
  const fresh = candidates.filter((c) => !recentSet.has(c.id));
  const pool = fresh.length ? fresh : candidates;

  // Prefer contextual candidates (battery/task) when available & fresh
  const contextual = pool.filter((c) => /_bat_|_task_|_buds_/.test(c.id));
  const chosenPool = contextual.length ? contextual : pool;
  const pick = chosenPool[Math.floor(Math.random() * chosenPool.length)] || candidates[0];
  const nextRecent = [pick.id, ...(Array.isArray(recentIds) ? recentIds.filter((id) => id !== pick.id) : [])].slice(0, MAX_RECENT);
  return { id: pick.id, text: pick.text, nextRecent };
};

export const composeSessionGreeting = async (ctx = {}) => {
  const lowBatUrgent = typeof ctx.batteryPct === "number" && ctx.batteryPct > 0 && ctx.batteryPct <= 15 && !ctx.isCharging;
  // Prefer pre-generated LLM greeting (0ms wait at boot!) unless battery is critically low
  if (!lowBatUrgent) {
    const cached = await consumeCachedLlmGreeting(ctx.language || null);
    if (cached?.text) return cached;
  }

  let recentIds = [];
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    recentIds = raw ? JSON.parse(raw) : [];
  } catch { /* ignore */ }

  const picked = pickFreshGreeting(ctx, recentIds);
  try { await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(picked.nextRecent)); } catch { /* ignore */ }
  return { ...picked, source: "template_fallback" };
};
