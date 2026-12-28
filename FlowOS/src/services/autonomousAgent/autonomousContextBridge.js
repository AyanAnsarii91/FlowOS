/**
 * Zero-cycle runtime bridge for:
 * 1) Last SCREEN_QUERY observation -> immediate follow-up execution ("download kar do", "ispe click karo")
 * 2) Pausing/resuming FOLLOWUP_WINDOW during active SCREEN_QUERY / VISUAL_TASK so commands never drop!
 */

const SCREEN_CONTEXT_TTL_MS = 90000;
const FOLLOWUP_ON_VISUAL_COMPLETE_MS = 12000;

let lastScreenObservation = { answer: "", source: "", pkg: "", ts: 0 };
let visualBusyDepth = 0;
let wakeHooks = { onBusyChange: null, onResumeFollowup: null };

export const registerVisualFollowupHooks = ({ onBusyChange = null, onResumeFollowup = null } = {}) => {
  wakeHooks = { onBusyChange, onResumeFollowup };
};

export const recordScreenQueryObservation = ({ answer = "", source = "", pkg = "" } = {}, nowMs = Date.now()) => {
  const clean = String(answer || "").trim().slice(0, 260);
  if (!clean) return;
  lastScreenObservation = { answer: clean, source: String(source || ""), pkg: String(pkg || ""), ts: nowMs };
};

export const getRecentScreenObservation = (nowMs = Date.now()) => {
  if (!lastScreenObservation.answer) return null;
  if (nowMs - lastScreenObservation.ts > SCREEN_CONTEXT_TTL_MS) return null;
  return { ...lastScreenObservation };
};

export const beginVisualTaskBusy = () => {
  visualBusyDepth += 1;
  try { wakeHooks.onBusyChange?.(true); } catch { /* ignore */ }
  return () => endVisualTaskBusy();
};

export const endVisualTaskBusy = (followupMs = FOLLOWUP_ON_VISUAL_COMPLETE_MS) => {
  visualBusyDepth = Math.max(0, visualBusyDepth - 1);
  if (visualBusyDepth === 0) {
    try { wakeHooks.onBusyChange?.(false); } catch { /* ignore */ }
    try { wakeHooks.onResumeFollowup?.(followupMs); } catch { /* ignore */ }
  }
};

export const isVisualExecutionBusy = () => visualBusyDepth > 0;

/**
 * Zero-LLM immediate follow-up matcher right after SCREEN_QUERY ("download kar do", "ispe click karo").
 */
export const matchPostScreenFollowup = (transcript = "", nowMs = Date.now()) => {
  const obs = getRecentScreenObservation(nowMs);
  if (!obs) return null;
  const clean = String(transcript || "").trim();
  const low = clean.toLowerCase();
  if (!low || low.length > 80) return null;

  if (/\b(?:download|install)\s*(?:kar\s*do|kar\s*de|karo|it|this|karna)\b|^install\b|^download\b/i.test(low)) {
    return {
      type: "VISUAL_TASK",
      payload: { goal: `Look at screen (${obs.answer.slice(0, 80)}) and perform: ${clean}` },
    };
  }
  if (/\b(?:ispe|is\s*pe|pehle|first|tap|click)\b.*\b(?:click|tap|khol|open|select)\b|\b(?:select\s+(?:these|all|photos|images))\b/i.test(low)) {
    return {
      type: "VISUAL_TASK",
      payload: { goal: clean },
    };
  }
  return null;
};

export const resetAutonomousContextForTest = () => {
  lastScreenObservation = { answer: "", source: "", pkg: "", ts: 0 };
  visualBusyDepth = 0;
  wakeHooks = { onBusyChange: null, onResumeFollowup: null };
};
