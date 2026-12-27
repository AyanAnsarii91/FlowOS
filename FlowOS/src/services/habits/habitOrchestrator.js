/**
 * Habit Learning Orchestrator:
 * - Coordinates consent-first habit anticipation with proactiveNudgePolicy.
 * - NEVER interrupts active voice states or running visualActionLoop.
 * - Reuses existing FlowContext onUserUnlock + UsageStats getRecentApps (zero native rebuild).
 */
import { shouldSpeakProactiveNudge } from "../proactive/proactiveNudgePolicy";
import {
  clearHabits,
  getHabitsSnapshot,
  hydrateHabits,
  isHabitEnabled,
  markHabitSuggested,
  recordAppOpen,
  recordHabitFeedback,
  seedFromUsageStats,
  setHabitEnabled,
} from "./habitTracker";
import { pickTopHabitSuggestion } from "./habitScorer";

const listeners = new Set();
let activeSuggestion = null;

const notify = () => {
  const snap = getActiveHabitSuggestion();
  listeners.forEach((cb) => {
    try { cb(snap); } catch { /* safe ignore */ }
  });
};

export const subscribeHabitSuggestion = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const getActiveHabitSuggestion = () => (activeSuggestion ? { ...activeSuggestion } : null);

/**
 * Evaluates whether a habit anticipation prompt may surface right now.
 * Purely injectable deps make this 100% unit-testable in Node.
 */
export const evaluateHabitNudge = async ({
  voiceState = "AMBIENT_STANDBY",
  isVisualBusy = false,
  language = "hinglish",
  nowMs = Date.now(),
  onPresent = null,
} = {}) => {
  if (isVisualBusy) return { presented: false, reason: "visual_task_busy" };

  const snap = getHabitsSnapshot();
  if (!snap.enabled) return { presented: false, reason: "habits_disabled" };

  const candidate = pickTopHabitSuggestion({
    buckets: snap.buckets,
    enabled: snap.enabled,
    lastGlobalSuggestTs: snap.lastGlobalSuggestTs,
    nowMs,
    language,
  });
  if (!candidate) return { presented: false, reason: "no_eligible_habit" };

  const policyDecision = shouldSpeakProactiveNudge({
    nudge: { id: `habit_${candidate.appKey}`, pairKey: `habit:${candidate.appKey}`, type: "habit", severity: "low" },
    voiceState,
    nowMs,
  });
  if (!policyDecision.speak) {
    return { presented: false, reason: policyDecision.reason };
  }

  activeSuggestion = { ...candidate, createdAt: nowMs };
  await markHabitSuggested({
    appKey: candidate.appKey,
    hourSlot: candidate.hourSlot,
    dayType: candidate.dayType,
    nowMs,
  });
  notify();
  if (typeof onPresent === "function") {
    try { onPresent(getActiveHabitSuggestion()); } catch { /* non-fatal */ }
  }
  return { presented: true, suggestion: getActiveHabitSuggestion() };
};

/**
 * Responds to the pending consent-first habit prompt.
 * NEVER auto-launches without accepted === true!
 */
export const respondToHabitSuggestion = async (accepted, { launchFn = null, nowMs = Date.now() } = {}) => {
  const current = activeSuggestion;
  if (!current) return { ok: false, reason: "no_active_suggestion" };
  activeSuggestion = null;
  notify();

  await recordHabitFeedback({
    appKey: current.appKey,
    hourSlot: current.hourSlot,
    dayType: current.dayType,
    accepted: Boolean(accepted),
    nowMs,
  });

  if (accepted && typeof launchFn === "function") {
    try {
      await launchFn({ packageName: current.packageName, appLabel: current.appLabel });
      await recordAppOpen({ packageName: current.packageName, appLabel: current.appLabel, nowMs });
      return { ok: true, accepted: true, launched: true, appLabel: current.appLabel };
    } catch (err) {
      return { ok: false, accepted: true, launched: false, reason: err?.message || "launch_failed" };
    }
  }
  return { ok: true, accepted: Boolean(accepted), launched: false, appLabel: current.appLabel };
};

export const resetHabitsAndDismiss = async () => {
  activeSuggestion = null;
  notify();
  return clearHabits();
};

export {
  hydrateHabits,
  isHabitEnabled,
  recordAppOpen,
  seedFromUsageStats,
  setHabitEnabled,
};
