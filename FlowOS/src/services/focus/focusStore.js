import AsyncStorage from "@react-native-async-storage/async-storage";

const STORE_KEY = "@flowos/focusmate/v1";
const MAX_EVENTS = 150;
const MAX_CHUNKS = 200;

export const APP_CATALOG = [
  { packageName: "com.instagram.android", label: "Instagram" },
  { packageName: "com.google.android.youtube", label: "YouTube" },
  { packageName: "com.pubg.imobile", label: "BGMI" },
  { packageName: "com.twitter.android", label: "X / Twitter" },
  { packageName: "com.facebook.katana", label: "Facebook" },
  { packageName: "com.zhiliaoapp.musically", label: "TikTok" },
  { packageName: "com.reddit.frontpage", label: "Reddit" },
  { packageName: "com.netflix.mediaclient", label: "Netflix" },
];

export const getPackageLabel = (pkg = "") => {
  const hit = APP_CATALOG.find((a) => a.packageName === pkg);
  if (hit) return hit.label;
  const tail = String(pkg || "").split(".").pop() || "App";
  return tail.charAt(0).toUpperCase() + tail.slice(1);
};

export const DEFAULT_FOCUS_STATE = {
  hydrated: false,
  goals: [
    { id: "g_deep", title: "Deep Work & Coding", targetDailyMin: 120, createdAt: Date.now() },
    { id: "g_study", title: "Reading & Learning", targetDailyMin: 45, createdAt: Date.now() },
  ],
  blocks: [
    { id: "b_morning", title: "Morning Deep Work", goalId: "g_deep", startMin: 540, endMin: 630, days: [1, 2, 3, 4, 5], status: "planned", focusMinutes: 0 },
    { id: "b_evening", title: "Evening Study", goalId: "g_study", startMin: 1080, endMin: 1125, days: [0, 1, 2, 3, 4, 5, 6], status: "planned", focusMinutes: 0 },
  ],
  activeBlock: null, // { id, blockId, title, goalId, plannedMin, startedAt, pausedAt, pausedMs, snoozeUntilMs, status }
  distractionEvents: [],
  memoryChunks: [
    { id: "m_init", type: "pattern", text: "Morning deep work sessions help protect coding streaks before social apps distract attention.", tags: ["coding", "morning", "streak"], importance: 0.75, createdAt: Date.now() },
  ],
  habitProfile: {
    totalFocusMinutes: 0,
    currentStreak: 0,
    bestStreak: 0,
    lastCompletedDate: "",
    hourlySuccess: Array(24).fill(0),
    topDistractors: {},
  },
  rules: {
    distractingApps: ["com.instagram.android", "com.google.android.youtube", "com.pubg.imobile", "com.twitter.android"],
    gracePeriodSec: 15,
    cooldownMin: 4,
    quietStartHour: 23,
    quietEndHour: 7,
    escalationMode: "pill_voice", // "pill_only" | "pill_voice" | "notification"
    coachMode: "gentle", // "gentle" | "strict" (Strict OFF by default)
    syncToMemory: false,
  },
  syncedKeys: [],
};

let state = JSON.parse(JSON.stringify(DEFAULT_FOCUS_STATE));
let hydratePromise = null;
const listeners = new Set();

const clone = () => ({
  hydrated: state.hydrated,
  goals: [...state.goals],
  blocks: [...state.blocks],
  activeBlock: state.activeBlock ? { ...state.activeBlock } : null,
  distractionEvents: [...state.distractionEvents],
  memoryChunks: [...state.memoryChunks],
  habitProfile: {
    ...state.habitProfile,
    hourlySuccess: [...(state.habitProfile.hourlySuccess || Array(24).fill(0))],
    topDistractors: { ...(state.habitProfile.topDistractors || {}) },
  },
  rules: {
    ...state.rules,
    distractingApps: [...(state.rules.distractingApps || [])],
  },
  syncedKeys: [...(state.syncedKeys || [])],
});

const notify = () => {
  const snap = clone();
  listeners.forEach((cb) => {
    try { cb(snap); } catch { /* safe ignore */ }
  });
};

const persist = async () => {
  try {
    const payload = clone();
    delete payload.hydrated;
    await AsyncStorage.setItem(STORE_KEY, JSON.stringify(payload));
  } catch { /* non-fatal */ }
};

export const getFocusStoreSnapshot = () => clone();
export const subscribeFocusStore = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const hydrateFocusStore = async () => {
  if (state.hydrated) return clone();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state = {
          ...JSON.parse(JSON.stringify(DEFAULT_FOCUS_STATE)),
          ...parsed,
          hydrated: true,
          rules: { ...DEFAULT_FOCUS_STATE.rules, ...(parsed.rules || {}) },
          habitProfile: { ...DEFAULT_FOCUS_STATE.habitProfile, ...(parsed.habitProfile || {}) },
        };
        if (!Array.isArray(state.habitProfile.hourlySuccess) || state.habitProfile.hourlySuccess.length !== 24) {
          state.habitProfile.hourlySuccess = Array(24).fill(0);
        }
      } else {
        state = { ...state, hydrated: true };
      }
    } catch {
      state = { ...state, hydrated: true };
    }
    notify();
    return clone();
  })();
  try {
    return await hydratePromise;
  } finally {
    hydratePromise = null;
  }
};

export const isQuietHours = (nowDate = new Date(), rules = state.rules) => {
  const h = nowDate.getHours();
  const s = Number(rules.quietStartHour ?? 23);
  const e = Number(rules.quietEndHour ?? 7);
  if (s === e) return false;
  return s < e ? h >= s && h < e : h >= s || h < e;
};

export const formatMinOfDay = (min = 0) => {
  const clamped = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

export const updateFocusRules = async (patch = {}) => {
  state = { ...state, rules: { ...state.rules, ...patch } };
  notify();
  await persist();
  return clone();
};

export const addFocusGoal = async ({ title, targetDailyMin = 60 }) => {
  const clean = String(title || "").trim();
  if (!clean) return clone();
  const goal = { id: `g_${Date.now()}`, title: clean, targetDailyMin: Math.max(10, Number(targetDailyMin) || 60), createdAt: Date.now() };
  state = { ...state, goals: [goal, ...state.goals] };
  await addMemoryChunk({ type: "goal", text: `Goal: ${clean} (${goal.targetDailyMin} min/day).`, tags: clean.toLowerCase().split(/\s+/), importance: 0.85 });
  return clone();
};

export const addFocusBlock = async (block) => {
  const clean = String(block?.title || "").trim();
  if (!clean) return clone();
  const rec = {
    id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    title: clean,
    goalId: block.goalId || state.goals[0]?.id || null,
    startMin: Number(block.startMin ?? 540),
    endMin: Number(block.endMin ?? 600),
    days: Array.isArray(block.days) && block.days.length ? block.days : [0, 1, 2, 3, 4, 5, 6],
    status: "planned",
    focusMinutes: 0,
  };
  state = { ...state, blocks: [...state.blocks, rec] };
  notify();
  await persist();
  return rec;
};

export const deleteFocusBlock = async (blockId) => {
  state = { ...state, blocks: state.blocks.filter((b) => b.id !== blockId) };
  notify();
  await persist();
};

export const replaceFocusBlocks = async (newBlocks = []) => {
  state = { ...state, blocks: Array.isArray(newBlocks) ? newBlocks : state.blocks };
  notify();
  await persist();
  return clone();
};

export const addMemoryChunk = async ({ type = "note", text, tags = [], importance = 0.6, syncedKey = "" }) => {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const chunk = {
    id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    text: clean.slice(0, 260),
    tags: Array.isArray(tags) ? tags.slice(0, 8) : [],
    importance: Math.max(0.1, Math.min(1, Number(importance) || 0.6)),
    syncedKey: syncedKey || `${type}:${clean.slice(0, 48).toLowerCase()}`,
    createdAt: Date.now(),
  };
  state = { ...state, memoryChunks: [chunk, ...state.memoryChunks].slice(0, MAX_CHUNKS) };
  notify();
  await persist();
  return chunk;
};

export const markChunkSynced = async (key) => {
  if (!key || state.syncedKeys.includes(key)) return;
  state = { ...state, syncedKeys: [key, ...state.syncedKeys].slice(0, 200) };
  await persist();
};

export const logDistractionEvent = async ({ blockId, packageName, durationSec = 15, tier = 1, action = "nudged" }) => {
  const appLabel = getPackageLabel(packageName);
  const evt = {
    id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    blockId: blockId || state.activeBlock?.blockId || null,
    packageName,
    appLabel,
    durationSec: Math.max(0, Number(durationSec) || 0),
    hour: new Date().getHours(),
    tier,
    action,
    ts: Date.now(),
  };
  const nextTop = { ...(state.habitProfile.topDistractors || {}) };
  nextTop[packageName] = (nextTop[packageName] || 0) + 1;
  state = {
    ...state,
    distractionEvents: [evt, ...state.distractionEvents].slice(0, MAX_EVENTS),
    habitProfile: { ...state.habitProfile, topDistractors: nextTop },
  };
  notify();
  await persist();
  return evt;
};

export const startActiveBlock = async ({ blockId = null, title = "Focus Session", goalId = null, plannedMin = 25 } = {}) => {
  state = {
    ...state,
    activeBlock: {
      id: `ab_${Date.now()}`,
      blockId,
      title: String(title || "Focus Session"),
      goalId,
      plannedMin: Math.max(5, Number(plannedMin) || 25),
      startedAt: Date.now(),
      pausedAt: null,
      pausedMs: 0,
      snoozeUntilMs: 0,
      status: "active",
    },
  };
  notify();
  await persist();
  return clone().activeBlock;
};

export const pauseActiveBlock = async () => {
  if (!state.activeBlock || state.activeBlock.status !== "active") return;
  state = { ...state, activeBlock: { ...state.activeBlock, status: "paused", pausedAt: Date.now() } };
  notify();
  await persist();
};

export const resumeActiveBlock = async () => {
  if (!state.activeBlock || state.activeBlock.status !== "paused") return;
  const extraPaused = state.activeBlock.pausedAt ? Math.max(0, Date.now() - state.activeBlock.pausedAt) : 0;
  state = {
    ...state,
    activeBlock: {
      ...state.activeBlock,
      status: "active",
      pausedAt: null,
      pausedMs: (state.activeBlock.pausedMs || 0) + extraPaused,
      snoozeUntilMs: 0,
    },
  };
  notify();
  await persist();
};

export const snoozeActiveBlock = async (minutes = 5) => {
  if (!state.activeBlock) return;
  state = {
    ...state,
    activeBlock: { ...state.activeBlock, snoozeUntilMs: Date.now() + Math.max(1, minutes) * 60000 },
  };
  notify();
  await persist();
};

export const getActiveElapsedSec = (ab = state.activeBlock) => {
  if (!ab) return 0;
  const ref = ab.status === "paused" && ab.pausedAt ? ab.pausedAt : Date.now();
  return Math.max(0, Math.floor((ref - ab.startedAt - (ab.pausedMs || 0)) / 1000));
};

export const finishActiveBlock = async (completed = true) => {
  const ab = state.activeBlock;
  if (!ab) return null;
  const elapsedMin = Math.max(1, Math.round(getActiveElapsedSec(ab) / 60));
  const todayStr = new Date().toISOString().slice(0, 10);
  const hour = new Date().getHours();
  const nextHourly = [...(state.habitProfile.hourlySuccess || Array(24).fill(0))];
  if (completed) nextHourly[hour] = (nextHourly[hour] || 0) + elapsedMin;
  let nextStreak = state.habitProfile.currentStreak || 0;
  if (completed && state.habitProfile.lastCompletedDate !== todayStr) {
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    nextStreak = state.habitProfile.lastCompletedDate === yesterday ? nextStreak + 1 : 1;
  }
  const nextBlocks = ab.blockId
    ? state.blocks.map((b) => (b.id === ab.blockId ? { ...b, status: completed ? "completed" : "skipped", focusMinutes: (b.focusMinutes || 0) + elapsedMin, completedAt: Date.now() } : b))
    : state.blocks;
  state = {
    ...state,
    blocks: nextBlocks,
    activeBlock: null,
    habitProfile: {
      ...state.habitProfile,
      totalFocusMinutes: (state.habitProfile.totalFocusMinutes || 0) + (completed ? elapsedMin : 0),
      currentStreak: nextStreak,
      bestStreak: Math.max(state.habitProfile.bestStreak || 0, nextStreak),
      lastCompletedDate: completed ? todayStr : state.habitProfile.lastCompletedDate,
      hourlySuccess: nextHourly,
    },
  };
  await addMemoryChunk({
    type: "reflection",
    text: `${completed ? "Completed" : "Ended early"} "${ab.title}" (${elapsedMin} min, streak ${nextStreak}).`,
    tags: [ab.title.toLowerCase(), completed ? "completed" : "skipped"],
    importance: completed ? 0.72 : 0.65,
  });
  return { completed, elapsedMin, title: ab.title };
};
