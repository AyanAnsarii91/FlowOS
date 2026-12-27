import { askAssistant } from "../ai/apiClient";
import { isOfflineOnlySync } from "../offline/core/offlineModeStore";
import { getUpcomingEvents } from "../native/system/personal/calendarService";
import {
  cancelTrigger,
  listTriggers,
  scheduleExactTrigger,
} from "../native/system/personal/exactAlarmService";
import { addMemoryChunk, replaceFocusBlocks } from "./focusStore";
import { getFocusContextSnippet } from "./focusRagEngine";

const FOCUS_TRIGGER_PREFIX = "focusmate_block_";

/**
 * Computes next epochMs for a given minute-of-day matching days[].
 */
export const computeNextBlockEpoch = (block) => {
  const now = new Date();
  const allowed = Array.isArray(block.days) && block.days.length ? block.days : [0, 1, 2, 3, 4, 5, 6];
  for (let offset = 0; offset < 8; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0, 0, 0, 0);
    d.setMinutes(Number(block.startMin) || 540);
    if (d.getTime() > Date.now() + 10000 && allowed.includes(d.getDay())) {
      return d.getTime();
    }
  }
  return Date.now() + 3600000;
};

/**
 * Schedules reboot-safe exact alarms for planned focus blocks via FlowTriggerStore.
 */
export const syncFocusBlockAlarms = async (blocks = []) => {
  const existing = await listTriggers();
  for (const t of existing) {
    if (String(t?.id || "").startsWith(FOCUS_TRIGGER_PREFIX)) {
      await cancelTrigger(t.id);
    }
  }
  let scheduled = 0;
  for (const block of blocks) {
    if (!block?.id) continue;
    const res = await scheduleExactTrigger({
      id: `${FOCUS_TRIGGER_PREFIX}${block.id}`,
      epochMs: computeNextBlockEpoch(block),
      payload: {
        title: `FocusMate: ${block.title}`,
        message: `Time for your ${Math.max(10, (block.endMin || 600) - (block.startMin || 540))}m focus block.`,
      },
    });
    if (res?.ok) scheduled++;
  }
  return { ok: true, scheduled };
};

/**
 * Zero-Gemini offline smart routine builder (respects Calendar events if granted).
 */
export const buildOfflineDailyRoutine = async (goals = []) => {
  let busyRanges = [];
  try {
    const cal = await getUpcomingEvents(16);
    if (cal?.ok && Array.isArray(cal.events)) {
      busyRanges = cal.events
        .filter((e) => !e.allDay && e.startMs > 0 && e.endMs > e.startMs)
        .map((e) => {
          const s = new Date(e.startMs);
          const en = new Date(e.endMs);
          return { startMin: s.getHours() * 60 + s.getMinutes(), endMin: en.getHours() * 60 + en.getMinutes() };
        });
    }
  } catch { /* calendar optional */ }

  const isBusy = (s, e) => busyRanges.some((r) => s < r.endMin && e > r.startMin);
  const slots = [
    { startMin: 540, endMin: 615 },  // 09:00-10:15
    { startMin: 660, endMin: 720 },  // 11:00-12:00
    { startMin: 900, endMin: 960 },  // 15:00-16:00
    { startMin: 1080, endMin: 1140 }, // 18:00-19:00
  ];
  const freeSlots = slots.filter((s) => !isBusy(s.startMin, s.endMin));
  const useGoals = goals.length ? goals : [{ id: "g_deep", title: "Deep Focus", targetDailyMin: 60 }];
  const generated = (freeSlots.length ? freeSlots : slots.slice(0, 2)).slice(0, Math.max(2, useGoals.length)).map((slot, idx) => {
    const g = useGoals[idx % useGoals.length];
    return {
      id: `b_auto_${Date.now()}_${idx}`,
      title: g.title,
      goalId: g.id,
      startMin: slot.startMin,
      endMin: slot.endMin,
      days: [0, 1, 2, 3, 4, 5, 6],
      status: "planned",
      focusMinutes: 0,
    };
  });
  await replaceFocusBlocks(generated);
  await syncFocusBlockAlarms(generated);
  await addMemoryChunk({
    type: "pattern",
    text: `Auto-built ${generated.length} focus blocks around calendar schedule.`,
    tags: ["routine", "schedule"],
    importance: 0.68,
  });
  return { ok: true, source: "offline_template", blocks: generated };
};

/**
 * Optional cloud AI Optimize Schedule — strictly skipped in offline_only mode.
 */
export const optimizeScheduleWithAi = async (store) => {
  if (isOfflineOnlySync()) {
    return { ok: false, skipped: "offline_only", message: "Offline-only mode active — using local template planner." };
  }
  const snippet = getFocusContextSnippet({ maxChars: 700 });
  try {
    const res = await askAssistant({
      text: `Give 2 short actionable sentences to optimize my daily focus schedule based on this context: ${snippet}`,
      speaker: "owner",
    });
    const advice = res?.reply || res?.message || "";
    if (advice) {
      await addMemoryChunk({ type: "pattern", text: `AI tip: ${advice.slice(0, 200)}`, tags: ["ai_tip", "schedule"], importance: 0.72 });
      return { ok: true, source: "cloud_ai", advice };
    }
    return { ok: false, message: "No suggestion returned." };
  } catch (err) {
    return { ok: false, message: err?.message || "Cloud optimization failed." };
  }
};
