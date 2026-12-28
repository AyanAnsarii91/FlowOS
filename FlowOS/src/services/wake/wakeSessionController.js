/**
 * Shared wake-gate & ambient-RAG session settings/state controller.
 * Syncs cleanly with useSessionStore for BOTH Offline and Online modes.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSessionStore } from "../../store/useSessionStore";
import { registerVisualFollowupHooks } from "../autonomousAgent/autonomousContextBridge";
import { DEFAULT_FOLLOWUP_MS } from "./wakeWordGate";

const SETTINGS_KEY = "flowos_wake_settings_v1";

export const DEFAULT_WAKE_SETTINGS = {
  wakeGateEnabled: true,
  wakeStrictness: "standard", // "standard" | "strict"
  ambientMemoryEnabled: true,
  sessionGreetingEnabled: true,
  followupWindowMs: DEFAULT_FOLLOWUP_MS,
};

let settingsCache = { ...DEFAULT_WAKE_SETTINGS };
let hydrated = false;
let currentState = "AMBIENT_STANDBY"; // "AMBIENT_STANDBY" | "AWAKE_LISTENING" | "FOLLOWUP_WINDOW"
let followupUntilMs = 0;
let followupPausedCount = 0;
const listeners = new Set();

export const pauseFollowupWindow = () => {
  followupPausedCount += 1;
  followupUntilMs = Math.max(followupUntilMs, Date.now() + 60000);
  try { useSessionStore.setState({ isAwake: true, awakeUntil: followupUntilMs }); } catch { /* ignore */ }
};

export const resumeFollowupWindow = (windowMs = 12000) => {
  followupPausedCount = Math.max(0, followupPausedCount - 1);
  if (followupPausedCount === 0) {
    setWakeSessionState("FOLLOWUP_WINDOW", { mode: "visual_resume", action: "post_visual", durationMs: Math.max(12000, Number(windowMs) || 12000) });
  }
};

registerVisualFollowupHooks({
  onBusyChange: (busy) => { if (busy) pauseFollowupWindow(); },
  onResumeFollowup: (ms) => resumeFollowupWindow(ms),
});

const notify = () => {
  const snap = getWakeSnapshot();
  listeners.forEach((cb) => { try { cb(snap); } catch { /* ignore */ } });
};

export const getWakeSettingsSync = () => ({ ...settingsCache });

export const getWakeSnapshot = () => ({
  settings: { ...settingsCache },
  state: currentState,
  followupUntilMs,
});

export const subscribeWakeState = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const hydrateWakeSettings = async () => {
  if (hydrated) return getWakeSettingsSync();
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      settingsCache = {
        ...DEFAULT_WAKE_SETTINGS,
        ...parsed,
        wakeStrictness: parsed?.wakeStrictness === "strict" ? "strict" : "standard",
      };
    }
  } catch { /* keep defaults */ }
  hydrated = true;
  try { useSessionStore.getState().setAwakeWindowMs?.(settingsCache.followupWindowMs); } catch { /* ignore */ }
  notify();
  return getWakeSettingsSync();
};

export const updateWakeSettings = async (patch = {}) => {
  settingsCache = {
    ...settingsCache,
    ...patch,
    wakeStrictness: (patch.wakeStrictness || settingsCache.wakeStrictness) === "strict" ? "strict" : "standard",
  };
  hydrated = true;
  try { useSessionStore.getState().setAwakeWindowMs?.(settingsCache.followupWindowMs); } catch { /* ignore */ }
  notify();
  try { await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settingsCache)); } catch { /* ignore */ }
  return getWakeSettingsSync();
};

export const setWakeSessionState = (nextState, { mode = "offline", action = "sync", cmdChars = 0, durationMs = null } = {}) => {
  const prev = currentState;
  currentState = nextState;
  const now = Date.now();
  if (nextState === "FOLLOWUP_WINDOW") {
    followupUntilMs = now + (Number(durationMs) || settingsCache.followupWindowMs || DEFAULT_FOLLOWUP_MS);
  } else if (nextState === "AWAKE_LISTENING") {
    followupUntilMs = now + (Number(durationMs) || settingsCache.followupWindowMs || DEFAULT_FOLLOWUP_MS);
  } else {
    followupUntilMs = 0;
  }

  try {
    const isAwake = nextState === "AWAKE_LISTENING" || nextState === "FOLLOWUP_WINDOW";
    useSessionStore.setState({ isAwake, awakeUntil: followupUntilMs });
  } catch { /* ignore */ }

  if (prev !== nextState || action !== "sync") {
    console.log(`[wake] mode=${mode} state=${prev}->${nextState} action=${action} cmd_chars=${cmdChars}`);
  }
  notify();
  return { state: currentState, followupUntilMs };
};

export const isWakeFollowupExpired = () =>
  followupPausedCount === 0 && currentState === "FOLLOWUP_WINDOW" && Date.now() >= followupUntilMs;

/**
 * Composes a dynamic zero-LLM greeting for session boot using live device & memory context.
 */
export const buildBootGreetingText = async ({ mode = "offline", language = "en", getBatteryFn, getTopPendingFn, composeFn, userName = "", audioSource = "phone", fallbackMemory = "" }) => {
  if (!settingsCache.sessionGreetingEnabled) return null;
  const [bat, pending] = await Promise.all([
    getBatteryFn?.().catch(() => ({ level: -1, isCharging: false })) || Promise.resolve({ level: -1, isCharging: false }),
    getTopPendingFn?.().catch(() => null) || Promise.resolve(null),
  ]);
  return composeFn({
    mode,
    language,
    userName,
    batteryPct: bat?.level,
    isCharging: Boolean(bat?.isCharging),
    audioSource,
    topPendingMemory: pending?.text || fallbackMemory,
  });
};

/**
 * Creates a lightweight deduped wake_config sender for online native WS sessions.
 * Keeps useAmbientLoop.js concise and well below 500 lines.
 */
export const createOnlineWakeConfigSync = ({ sendControlFrame, getBatteryInfo, getAudioSource }) => {
  let lastJson = "";
  const push = async (force = false) => {
    try {
      const cfg = getWakeSettingsSync();
      const bat = await getBatteryInfo?.().catch(() => ({ level: -1, isCharging: false }));
      const payload = {
        type: "wake_config",
        ...cfg,
        batteryPct: typeof bat?.level === "number" ? bat.level : -1,
        isCharging: Boolean(bat?.isCharging),
        audioSource: getAudioSource?.() || "phone",
        language: "en",
      };
      const raw = JSON.stringify(payload);
      if (!force && raw === lastJson) return false;
      const ok = await sendControlFrame?.(payload);
      if (ok) lastJson = raw;
      return Boolean(ok);
    } catch {
      return false;
    }
  };
  return { push, reset: () => { lastJson = ""; } };
};
