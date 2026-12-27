import { Dimensions } from "react-native";
import { setHudStatus } from "../../../hudBridge";
import {
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  tapAt,
} from "../../../native/system/accessibility/accessibilityService";
import { locateAndTap } from "../../../ai/visionClient";
import { isSafeScreen, openUrlWithFallback } from "../../recipeUtils";
import { createStepTimer } from "../../../../utils/stepTimer";

export const IG_PACKAGE = "com.instagram.android";

export const setIgHud = (label, orbState = "thinking", autoClearMs = 5000) => {
  setHudStatus(label, orbState, autoClearMs);
};

export const finishIgHud = (label = "Done") => {
  setHudStatus(label, "listening", 2200);
};

const DM_STRONG_SIGNALS = [
  "select multiple messages",
  "new message",
  "direct messages",
  "message requests",
  "search messages",
  "send a message",
];

const HOME_TRAY_SIGNALS = [
  "reels tray container",
  "add to story",
  "your story",
];

export const isDmOrInboxScreen = (nodes = []) => {
  const labels = nodes.map((n) => norm(nodeLabel(n))).filter(Boolean);
  // Home feed / Stories tray is never a DM/Inbox screen
  if (labels.some((lbl) => HOME_TRAY_SIGNALS.some((s) => lbl.includes(s)))) {
    return false;
  }
  return labels.some((lbl) => DM_STRONG_SIGNALS.some((s) => lbl.includes(s)));
};

export const describeActiveHint = (nodes = []) =>
  nodes
    .map((n) => nodeLabel(n))
    .filter((s) => s && s.length <= 28)
    .slice(0, 4)
    .join(" | ");

export const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/w/g, "v");

export const nodeText = (n) => String(n?.text || "").trim();
export const nodeDesc = (n) => String(n?.contentDescription || "").trim();
export const nodeLabel = (n) => `${nodeText(n)} ${nodeDesc(n)}`.trim();
export const isVisible = (n) => n && n.isVisibleToUser !== false;
export const isEditNode = (n) =>
  Boolean(n?.isEditable) || String(n?.className || "").toLowerCase().includes("edittext");

export const getCenter = (n) => {
  if (Number.isFinite(Number(n?.cx)) && Number.isFinite(Number(n?.cy))) {
    return { cx: Math.round(Number(n.cx)), cy: Math.round(Number(n.cy)) };
  }
  const b = n?.bounds;
  if (!b) return null;
  const cx = Math.round((Number(b.left) + Number(b.right)) / 2);
  const cy = Math.round((Number(b.top) + Number(b.bottom)) / 2);
  return Number.isFinite(cx) && Number.isFinite(cy) && cx > 0 && cy > 0 ? { cx, cy } : null;
};

export const tapNode = async (n) => {
  const c = getCenter(n);
  return c ? tapAt(c.cx, c.cy) : false;
};

export const fetchTree = async (timeoutMs = 2400, meta = {}) => {
  const timer = meta.timer || createStepTimer("ig:tree");
  const attempt = meta.attempt ?? 1;
  const remaining = meta.budget ? Math.max(0, meta.budget.limitMs - meta.budget.usedMs) : timeoutMs;
  const effectiveTimeout = Math.max(250, Math.min(timeoutMs, remaining || 250));
  if (meta.budget && remaining <= 0) {
    console.warn(`[ig:tree] attempt=${attempt} skipped budget_exhausted used=${meta.budget.usedMs}ms`);
    return [];
  }
  const t0 = Date.now();
  let timedOut = false;
  try {
    const raw = await Promise.race([
      getScreenTree(),
      new Promise((resolve) => setTimeout(() => { timedOut = true; resolve([]); }, effectiveTimeout)),
    ]);
    const list = Array.isArray(raw) ? raw.filter(isVisible) : [];
    const dt = Date.now() - t0;
    if (meta.budget) meta.budget.usedMs += dt;
    console.log(`[ig:tree] attempt=${attempt} node_count=${list.length} timed_out=${timedOut} dt=${dt}ms total=${timer.elapsed()}ms`);
    return list;
  } catch {
    const dt = Date.now() - t0;
    if (meta.budget) meta.budget.usedMs += dt;
    console.log(`[ig:tree] attempt=${attempt} node_count=0 timed_out=err dt=${dt}ms total=${timer.elapsed()}ms`);
    return [];
  }
};

export const isInInstagram = (nodes) =>
  nodes.some((n) => String(n?.packageName || "").toLowerCase().startsWith(IG_PACKAGE));

export const ensureInstagramReady = async () => {
  let accessOn = await isAccessibilityEnabled();
  if (!accessOn) {
    await nativeDelay(200);
    accessOn = await isAccessibilityEnabled();
  }
  if (accessOn) {
    const existing = await fetchTree();
    if (isInInstagram(existing)) {
      if (!isSafeScreen(existing)) {
        return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
      }
      return { ok: true, accessibilityOff: false, nodes: existing, instant: true };
    }
  }

  const launched =
    (await launchAppByPackage(IG_PACKAGE)) ||
    (await openUrlWithFallback("instagram://", "https://www.instagram.com"));
  if (!launched) {
    return { ok: false, code: "INSTAGRAM_ERROR", context: { app: "Instagram", reason: "launch_failed" } };
  }
  if (!accessOn) {
    return { ok: true, accessibilityOff: true, nodes: [] };
  }
  await nativeDelay(600);
  let nodes = [];
  for (let i = 0; i < 3; i += 1) {
    nodes = await fetchTree(2800);
    if (isInInstagram(nodes)) break;
    await nativeDelay(300);
  }
  if (!isSafeScreen(nodes)) {
    return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
  }
  return { ok: true, accessibilityOff: false, nodes, instant: false };
};

export const findByLabels = (
  nodes,
  labels,
  { exactFirst = true, exactOnly = false, skipEditable = true, minYRatio = 0 } = {}
) => {
  const normed = labels.map(norm);
  const winH = Dimensions.get("window")?.height || 0;
  const minY = minYRatio > 0 && winH > 0 ? winH * minYRatio : 0;
  const hits = nodes.filter((n) => {
    const c = getCenter(n);
    if (!isVisible(n) || !c) return false;
    if (minY > 0 && c.cy < minY) return false;
    if (skipEditable && isEditNode(n)) return false;
    const t = norm(nodeText(n));
    const d = norm(nodeDesc(n));
    const combined = `${t} ${d}`.trim();
    if (!combined) return false;
    if (exactOnly) return normed.some((q) => t === q || d === q);
    return normed.some((q) => t === q || d === q || combined.includes(q));
  });
  if (!hits.length) return null;
  hits.sort((a, b) => {
    if (exactFirst) {
      const aExact = normed.some((q) => norm(nodeText(a)) === q || norm(nodeDesc(a)) === q) ? 1 : 0;
      const bExact = normed.some((q) => norm(nodeText(b)) === q || norm(nodeDesc(b)) === q) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
    }
    return (b.isClickable ? 1 : 0) - (a.isClickable ? 1 : 0);
  });
  return hits[0];
};

/** Dynamic tap helper: UI tree match first, Vision locateAndTap fallback second. */
export const tapByLabelsOrVision = async (nodes, labels, visionInstruction, opts = {}) => {
  const hit = findByLabels(nodes, labels, opts);
  if (hit && (await tapNode(hit))) {
    const b = hit?.bounds || {};
    console.log(
      `[recipe:instagram] findMatch text="${nodeText(hit)}" contentDesc="${nodeDesc(hit)}" viewId="${hit?.viewIdResourceName || ""}" bounds=${JSON.stringify(b)}`
    );
    return { ok: true, via: "tree", label: nodeLabel(hit), node: hit };
  }
  if (visionInstruction) {
    const vRes = await locateAndTap(visionInstruction);
    console.log(`[recipe:instagram] vision_fallback instruction="${visionInstruction}" ok=${Boolean(vRes?.ok)}`);
    if (vRes?.ok) return { ok: true, via: "vision", label: vRes.label || visionInstruction };
  }
  return { ok: false, via: "none" };
};
