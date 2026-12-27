/**
 * Local rolling Habit Bucket Store (capped <= 120 keys, <= 40 KB JSON, 30-day decay).
 * Supports injected storage adapter so both AsyncStorage and pure-Node tests run identically.
 */
import {
  deriveFriendlyLabel,
  getIstTimeBucket,
  isHabitAppExcluded,
  normalizeHabitAppKey,
} from "./habitPrivacyFilter";

export const HABIT_STORAGE_KEY = "flowos-habit-buckets-v1";
export const MAX_HABIT_KEYS = 120;
export const MAX_HABIT_BYTES = 40000;
export const DECAY_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DISTINCT_DAYS = 14;

let storageAdapter = null;
let hydrated = false;
let state = {
  enabled: true,
  buckets: {},
  lastGlobalSuggestTs: 0,
  updatedAt: 0,
};

const getDefaultStorage = () => {
  if (storageAdapter) return storageAdapter;
  try {
    // Lazy require avoids breaking pure-Node unit tests without RN environment
    const mod = require("@react-native-async-storage/async-storage");
    storageAdapter = mod?.default || mod;
  } catch {
    storageAdapter = {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
    };
  }
  return storageAdapter;
};

export const configureHabitStorage = (adapter) => {
  storageAdapter = adapter || null;
  hydrated = false;
};

const bucketKeyOf = (appKey, hourSlot, dayType) => `${appKey}|${dayType}|${hourSlot}`;

const pruneBuckets = (buckets, nowMs = Date.now()) => {
  const entries = Object.entries(buckets || {}).filter(([, b]) => {
    if (!b || !b.appKey) return false;
    return nowMs - (Number(b.lastOpenTs) || 0) <= DECAY_MS;
  });

  // Sort by recency + frequency descending
  entries.sort((a, b) => {
    const scoreA = (Number(a[1].count) || 0) * 1e9 + (Number(a[1].lastOpenTs) || 0);
    const scoreB = (Number(b[1].count) || 0) * 1e9 + (Number(b[1].lastOpenTs) || 0);
    return scoreB - scoreA;
  });

  const capped = entries.slice(0, MAX_HABIT_KEYS);
  const next = Object.fromEntries(capped);
  let json = JSON.stringify(next);
  while (json.length > MAX_HABIT_BYTES && capped.length > 0) {
    capped.pop();
    const trimmed = Object.fromEntries(capped);
    json = JSON.stringify(trimmed);
    if (json.length <= MAX_HABIT_BYTES) return trimmed;
  }
  return next;
};

const persist = async () => {
  try {
    state.updatedAt = Date.now();
    await getDefaultStorage().setItem(HABIT_STORAGE_KEY, JSON.stringify(state));
  } catch { /* non-fatal */ }
};

export const hydrateHabits = async ({ force = false } = {}) => {
  if (hydrated && !force) return getHabitsSnapshot();
  try {
    const raw = await getDefaultStorage().getItem(HABIT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        state = {
          enabled: parsed.enabled !== false,
          buckets: pruneBuckets(parsed.buckets || {}),
          lastGlobalSuggestTs: Number(parsed.lastGlobalSuggestTs) || 0,
          updatedAt: Number(parsed.updatedAt) || 0,
        };
      }
    }
  } catch { /* safe reset */ }
  hydrated = true;
  return getHabitsSnapshot();
};

export const getHabitsSnapshot = () => ({
  enabled: state.enabled,
  lastGlobalSuggestTs: state.lastGlobalSuggestTs,
  buckets: { ...state.buckets },
  bucketCount: Object.keys(state.buckets).length,
});

export const getTopHabits = (limit = 5) =>
  Object.values(state.buckets)
    .filter((b) => b && (Number(b.count) || 0) > 0)
    .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0) || (Number(b.lastOpenTs) || 0) - (Number(a.lastOpenTs) || 0))
    .slice(0, Math.max(1, limit));

export const getLastOpenTs = (appKey) => {
  let latest = 0;
  for (const b of Object.values(state.buckets)) {
    if (b?.appKey === appKey && Number(b.lastOpenTs) > latest) {
      latest = Number(b.lastOpenTs);
    }
  }
  return latest;
};

export const recordAppOpen = async ({ packageName = "", appLabel = "", nowMs = Date.now(), dedupeMs = 0 } = {}) => {
  if (isHabitAppExcluded({ packageName, appLabel })) return { recorded: false, reason: "excluded_app" };
  const appKey = normalizeHabitAppKey(packageName, appLabel);
  if (!appKey) return { recorded: false, reason: "empty_key" };

  if (dedupeMs > 0) {
    const prevTs = getLastOpenTs(appKey);
    if (prevTs > 0 && nowMs - prevTs < dedupeMs) {
      return { recorded: false, reason: "deduped" };
    }
  }

  const { hourSlot, dayType, dayKey } = getIstTimeBucket(nowMs);
  const key = bucketKeyOf(appKey, hourSlot, dayType);
  const prev = state.buckets[key] || {
    appKey,
    packageName: String(packageName || "").trim(),
    appLabel: deriveFriendlyLabel(packageName, appLabel),
    hourSlot,
    dayType,
    count: 0,
    distinctDays: [],
    lastOpenTs: 0,
    dismissedCount: 0,
    lastSuggestedTs: 0,
    lastAcceptedTs: 0,
  };

  const days = Array.isArray(prev.distinctDays) ? [...prev.distinctDays] : [];
  if (!days.includes(dayKey)) days.push(dayKey);
  if (days.length > MAX_DISTINCT_DAYS) days.splice(0, days.length - MAX_DISTINCT_DAYS);

  state.buckets[key] = {
    ...prev,
    packageName: String(packageName || prev.packageName || "").trim(),
    appLabel: deriveFriendlyLabel(packageName || prev.packageName, appLabel || prev.appLabel),
    count: (Number(prev.count) || 0) + 1,
    distinctDays: days,
    lastOpenTs: nowMs,
  };
  state.buckets = pruneBuckets(state.buckets, nowMs);
  await persist();
  return { recorded: true, key, bucket: state.buckets[key] };
};

export const recordHabitFeedback = async ({ appKey, hourSlot, dayType, accepted = false, nowMs = Date.now() } = {}) => {
  const key = bucketKeyOf(appKey, hourSlot, dayType);
  const prev = state.buckets[key];
  if (!prev) return { updated: false };
  state.lastGlobalSuggestTs = nowMs;
  state.buckets[key] = {
    ...prev,
    lastSuggestedTs: nowMs,
    lastAcceptedTs: accepted ? nowMs : (Number(prev.lastAcceptedTs) || 0),
    dismissedCount: accepted ? Math.max(0, (Number(prev.dismissedCount) || 0) - 1) : (Number(prev.dismissedCount) || 0) + 1,
  };
  await persist();
  return { updated: true, bucket: state.buckets[key] };
};

export const markHabitSuggested = async ({ appKey, hourSlot, dayType, nowMs = Date.now() } = {}) => {
  const key = bucketKeyOf(appKey, hourSlot, dayType);
  if (state.buckets[key]) {
    state.buckets[key] = { ...state.buckets[key], lastSuggestedTs: nowMs };
  }
  state.lastGlobalSuggestTs = nowMs;
  await persist();
};

export const setHabitEnabled = async (enabled) => {
  state.enabled = Boolean(enabled);
  await persist();
  return state.enabled;
};

export const isHabitEnabled = () => state.enabled !== false;

/** Soft seed using already-compiled FlowUsageStats getRecentApps() if granted. */
export const seedFromUsageStats = async (getRecentAppsFn, nowMs = Date.now()) => {
  if (typeof getRecentAppsFn !== "function") return 0;
  try {
    const res = await getRecentAppsFn(12);
    if (!res?.ok || !Array.isArray(res.apps)) return 0;
    let seeded = 0;
    for (const app of res.apps) {
      const pkg = String(app?.packageName || "").trim();
      const ts = Number(app?.lastTimeUsed) || 0;
      if (!pkg || ts <= 0 || isHabitAppExcluded({ packageName: pkg })) continue;
      if (nowMs - ts > DECAY_MS) continue;
      const out = await recordAppOpen({ packageName: pkg, nowMs: ts, dedupeMs: 30 * 60 * 1000 });
      if (out.recorded) seeded += 1;
    }
    return seeded;
  } catch {
    return 0;
  }
};

export const clearHabits = async () => {
  state = {
    enabled: state.enabled,
    buckets: {},
    lastGlobalSuggestTs: 0,
    updatedAt: Date.now(),
  };
  try {
    await getDefaultStorage().removeItem(HABIT_STORAGE_KEY);
  } catch { /* non-fatal */ }
  return getHabitsSnapshot();
};
