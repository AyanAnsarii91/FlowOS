/**
 * Self-correction, visual screen-hash comparison, nudge recovery & action execution
 * for the Universal Autonomous Visual Agent (pure JS with injectable native hooks).
 */
import { pixelToNorm1000 } from "./coordMapper.js";

export const computeScreenHash = (base64 = "") => {
  const s = String(base64 || "");
  if (!s) return "";
  const len = s.length;
  const q1 = Math.floor(len * 0.25);
  const mid = Math.floor(len * 0.5);
  const q3 = Math.floor(len * 0.75);
  const sample = `${len}:${s.slice(0, 24)}:${s.slice(q1, q1 + 20)}:${s.slice(mid, mid + 20)}:${s.slice(q3, q3 + 20)}:${s.slice(-24)}`;
  let h = 2166136261;
  for (let i = 0; i < sample.length; i += 1) {
    h ^= sample.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

export const evaluateTransition = ({ beforeSig = "", beforeHash = "", afterSig = "", afterHash = "" } = {}) => {
  const sigKnown = Boolean(beforeSig && afterSig);
  const hashKnown = Boolean(beforeHash && afterHash);
  if (sigKnown && afterSig !== beforeSig) return { changed: true, reason: "tree_changed" };
  if (hashKnown && afterHash !== beforeHash) return { changed: true, reason: "pixels_changed" };
  if (!sigKnown && !hashKnown) return { changed: true, reason: "unverified" };
  return { changed: false, reason: "screen_unchanged" };
};

export const buildFailureFeedback = ({
  prevAction = "",
  tappedPoint = null,
  targetNode = null,
  geometry = {},
  screenUnchanged = true,
  customNote = "",
} = {}) => {
  const tappedNormXY = tappedPoint
    ? pixelToNorm1000(tappedPoint.x, tappedPoint.y, geometry)
    : null;
  const label = String(targetNode?.text || targetNode?.contentDescription || "").trim().slice(0, 40);
  return {
    action: String(prevAction || ""),
    tappedNormXY,
    tappedLabel: label || null,
    screenUnchanged: Boolean(screenUnchanged),
    instruction:
      customNote ||
      `Previous action "${prevAction}"${tappedNormXY ? ` at (${tappedNormXY.x},${tappedNormXY.y})` : ""}${label ? ` on "${label}"` : ""} did NOT change the screen or reach the goal. Pick a DIFFERENT markId/coordinate, scroll, or press_back.`,
  };
};

export const computeNudgePoints = (point, geometry = {}) => {
  if (!point) return [];
  const sw = Math.max(1, Number(geometry.screenWidth || geometry.width || 1080));
  const sh = Math.max(1, Number(geometry.screenHeight || geometry.height || 2400));
  const offsets = [
    [-20, -14],
    [20, 14],
    [0, -28],
  ];
  return offsets.map(([dx, dy]) => ({
    x: Math.max(4, Math.min(sw - 4, Math.round(point.x + dx))),
    y: Math.max(4, Math.min(sh - 4, Math.round(point.y + dy))),
  }));
};

const tapBest = async (targetPoint, { clickNodeById, clickNearestClickable, tapAtWithResult, tapAt }) => {
  if (!targetPoint) return false;
  if (targetPoint.markId && typeof clickNodeById === "function") {
    const okNode = await clickNodeById(String(targetPoint.markId));
    if (okNode) return true;
  }
  if (typeof clickNearestClickable === "function" && targetPoint.source !== "norm_xy") {
    const nearRes = await clickNearestClickable(targetPoint.x, targetPoint.y);
    if (nearRes?.ok) return true;
  }
  if (typeof tapAtWithResult === "function") {
    const r = await tapAtWithResult(targetPoint.x, targetPoint.y, 100);
    if (r?.ok) return true;
  }
  return typeof tapAt === "function" ? Boolean(await tapAt(targetPoint.x, targetPoint.y)) : false;
};

/** Executes all unified visual agent primitives cleanly (injectable native hooks). */
export const executeUnifiedVisualAction = async (step = {}, targets = {}, hooks = {}) => {
  const action = String(step?.action || "").toLowerCase();
  const pt = targets.primary;

  if (action === "tap_mark" || action === "tap_node" || action === "tap_xy") {
    return tapBest(pt, hooks);
  }
  if (action === "long_press_mark" || action === "long_press_xy") {
    if (!pt || typeof hooks.longPressAt !== "function") return false;
    const res = await hooks.longPressAt(pt.x, pt.y, Number(step?.holdMs) || 600);
    return Boolean(res?.ok);
  }
  if (action === "multi_tap") {
    const pts = (targets.batchPoints || []).map((p) => ({ x: p.x, y: p.y }));
    if (!pts.length) return false;
    if (typeof hooks.batchTapSequence === "function") {
      const res = await hooks.batchTapSequence(pts, 220);
      return Boolean(res?.ok && Number(res?.completedCount) > 0);
    }
    let okCount = 0;
    for (const p of pts) {
      if (await hooks.tapAt?.(p.x, p.y)) okCount += 1;
      await hooks.delay?.(220);
    }
    return okCount > 0;
  }
  if (action === "drag") {
    const from = targets.dragFrom;
    const to = targets.dragTo;
    if (!from || !to) return false;
    if (typeof hooks.dragFromTo === "function") {
      const res = await hooks.dragFromTo(from.x, from.y, to.x, to.y, Number(step?.durationMs) || 450);
      return Boolean(res?.ok);
    }
    return Boolean(await hooks.swipe?.(from.x, from.y, to.x, to.y, Number(step?.durationMs) || 450));
  }
  if (action === "type_text") {
    if (pt) {
      await tapBest(pt, hooks);
      await hooks.delay?.(200);
    }
    const text = String(step?.text || "");
    let ok = typeof hooks.typeText === "function" ? Boolean(await hooks.typeText(text)) : false;
    if (!ok && typeof hooks.typeTextWithClipboardFallback === "function") {
      ok = Boolean(await hooks.typeTextWithClipboardFallback(text));
    }
    if (step?.submitIme && typeof hooks.performImeAction === "function") {
      await hooks.delay?.(140);
      await hooks.performImeAction();
    }
    return ok;
  }
  if (action === "submit") {
    return typeof hooks.performImeAction === "function" ? Boolean(await hooks.performImeAction()) : false;
  }
  if (action === "scroll") {
    const dir = ["up", "down", "left", "right"].includes(step?.direction) ? step.direction : "down";
    return typeof hooks.performScroll === "function" ? Boolean(await hooks.performScroll(dir)) : false;
  }
  if (action === "press_back" || action === "back") return Boolean(await hooks.globalAction?.("BACK"));
  if (action === "home") return Boolean(await hooks.globalAction?.("HOME"));
  if (action === "recents") return Boolean(await hooks.globalAction?.("RECENTS"));
  if (action === "notifications") return Boolean(await hooks.globalAction?.("NOTIFICATIONS"));
  if (action === "open_app") {
    return step?.appName ? Boolean(await hooks.launchAppByPackage?.(String(step.appName))) : false;
  }
  if (action === "wait") {
    await hooks.delay?.(650);
    return true;
  }
  return false;
};
