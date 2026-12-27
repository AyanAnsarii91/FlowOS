/**
 * Deterministic, zero-LLM habit anticipation scorer.
 * Enforces distinct-day repetition (anti-binge), recency decay, rejection backoff,
 * auto-mute after 4 dismissals, per-app & global cooldowns, and consent-first copy.
 */
import { getIstTimeBucket } from "./habitPrivacyFilter";

export const HABIT_SCORER_DEFAULTS = {
  minOccurrences: 4,
  recentWindowDays: 14,
  recentMinOccurrences: 3,
  minConfidence: 0.65,
  perAppCooldownMs: 6 * 60 * 60 * 1000,
  globalCooldownMs: 90 * 60 * 1000,
  recentOpenSuppressMs: 30 * 60 * 1000,
  dismissBackoffAt: 2,
  autoMuteAt: 4,
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const hourDistance = (h1, h2) => {
  const diff = Math.abs(h1 - h2);
  return Math.min(diff, 24 - diff);
};

const formatHour12 = (hour24) => {
  const h = ((Number(hour24) % 24) + 24) % 24;
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
};

const buildSuggestionCopy = (appLabel, hourSlot, language = "hinglish") => {
  const safeLabel = String(appLabel || "App").trim().slice(0, 24);
  const timeStr = formatHour12(hourSlot);
  if (language === "en") {
    return `It's around ${timeStr} — want me to open ${safeLabel}?`;
  }
  return `Roz ${timeStr} ke aas-paas ${safeLabel} kholte ho — open kar du?`;
};

/**
 * Pure scorer returning ranked anticipation candidates for the current IST window.
 * Never suggests an app opened in the last 30m, dismissed >= 4 times, or on cooldown.
 */
export const scoreHabitCandidates = ({
  buckets = {},
  enabled = true,
  lastGlobalSuggestTs = 0,
  nowMs = Date.now(),
  language = "hinglish",
  options = {},
} = {}) => {
  if (!enabled) return [];
  const cfg = { ...HABIT_SCORER_DEFAULTS, ...(options || {}) };

  if (lastGlobalSuggestTs > 0 && nowMs - lastGlobalSuggestTs < cfg.globalCooldownMs) {
    return [];
  }

  const { hourSlot, dayType } = getIstTimeBucket(nowMs);
  const list = Object.values(buckets || {});
  if (!list.length) return [];

  // Track latest open + latest suggestion per appKey across all buckets
  const latestOpenByApp = new Map();
  const latestSuggestByApp = new Map();
  for (const b of list) {
    if (!b?.appKey) continue;
    const oTs = Number(b.lastOpenTs) || 0;
    const sTs = Number(b.lastSuggestedTs) || 0;
    if (oTs > (latestOpenByApp.get(b.appKey) || 0)) latestOpenByApp.set(b.appKey, oTs);
    if (sTs > (latestSuggestByApp.get(b.appKey) || 0)) latestSuggestByApp.set(b.appKey, sTs);
  }

  const candidates = [];
  for (const b of list) {
    if (!b?.appKey) continue;
    const hDist = hourDistance(Number(b.hourSlot) || 0, hourSlot);
    if (hDist > 1) continue; // Only current hour or ±1 adjacent hour

    const dismissed = Number(b.dismissedCount) || 0;
    if (dismissed >= cfg.autoMuteAt) continue; // Auto-muted after 4 dismissals

    const lastOpenForApp = latestOpenByApp.get(b.appKey) || 0;
    if (lastOpenForApp > 0 && nowMs - lastOpenForApp < cfg.recentOpenSuppressMs) continue;

    const lastSugForApp = latestSuggestByApp.get(b.appKey) || 0;
    const cooldownMult = dismissed >= cfg.dismissBackoffAt ? dismissed : 1;
    if (lastSugForApp > 0 && nowMs - lastSugForApp < cfg.perAppCooldownMs * cooldownMult) continue;

    const count = Number(b.count) || 0;
    const distinctCount = Array.isArray(b.distinctDays) ? b.distinctDays.length : 1;
    const ageDays = Math.max(0, (nowMs - (Number(b.lastOpenTs) || 0)) / MS_PER_DAY);

    // Anti-binge gate: require multi-day repetition (>= 4 distinct days OR >= 3 days within 14d)
    const meetsRepetition =
      distinctCount >= cfg.minOccurrences ||
      (distinctCount >= cfg.recentMinOccurrences && ageDays <= cfg.recentWindowDays);
    if (!meetsRepetition || count < cfg.recentMinOccurrences) continue;

    const hourWeight = hDist === 0 ? 1.0 : 0.65;
    const dayWeight = b.dayType === dayType ? 1.0 : 0.6;
    const recencyWeight = Math.exp(-ageDays / 14);
    const freqFactor = Math.min(1, distinctCount / 4);
    const dismissPenalty = Math.max(0.4, 1 - dismissed * 0.15);

    const confidence = Number((hourWeight * dayWeight * (0.35 + 0.65 * recencyWeight) * (0.7 + 0.3 * freqFactor) * dismissPenalty).toFixed(3));
    if (confidence < cfg.minConfidence) continue;

    candidates.push({
      appKey: b.appKey,
      packageName: b.packageName || "",
      appLabel: b.appLabel || b.appKey,
      hourSlot: Number(b.hourSlot) || 0,
      dayType: b.dayType,
      count,
      distinctDaysCount: distinctCount,
      dismissedCount: dismissed,
      confidence,
      prompt: buildSuggestionCopy(b.appLabel || b.appKey, hourSlot, language),
    });
  }

  candidates.sort((a, b) => b.confidence - a.confidence || b.count - a.count);
  return candidates;
};

export const pickTopHabitSuggestion = (ctx) => scoreHabitCandidates(ctx)[0] || null;
