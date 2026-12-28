import {
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  tapAt,
} from "../../../native/system/accessibility/accessibilityService";
import { getScreenSignature, isSafeScreen } from "../../recipeUtils";
import { locateAndTap } from "../../../ai/visionClient";
import { runVisualTask } from "../../../visualAgent/visualActionLoop";

const PLAY_STORE_PKG = "com.android.vending";
const MAX_STEPS = 12;

const PROFILE_HINTS = ["signed in", "account", "profile", "@"];
const MANAGE_LABELS = [
  "manage apps & device",
  "manage apps",
  "apps & device",
  "apps and device",
  "ऐप और डिवाइस मैनेज करें",
  "डिवाइस मैनेज करें",
];
const IN_PROGRESS_LABELS = ["cancel all", "updating apps", "सभी को रद्द करें"];
const CHECKING_LABELS = ["checking for updates", "अपडेट देखे जा रहे हैं"];
const UPDATES_ROW_LABELS = [
  "updates available",
  "check for updates",
  "see details",
  "see recent updates",
  "updates",
  "अपडेट उपलब्ध हैं",
  "विवरण देखें",
  "अपडेट",
];
const UPDATE_ALL_LABELS = ["update all", "सभी को अपडेट करें"];
const UP_TO_DATE_LABELS = ["all apps up to date", "no updates available", "सभी ऐप अप-टू-डेट हैं"];

const norm = (s) => String(s || "").trim().toLowerCase();
const nodeText = (n) => String(n?.text || "").trim();
const nodeDesc = (n) => String(n?.contentDescription || "").trim();
const nodeLabel = (n) => `${nodeText(n)} ${nodeDesc(n)}`.trim();
const isVisible = (n) => n && n.isVisibleToUser !== false;
const isEditNode = (n) =>
  Boolean(n?.isEditable) || String(n?.className || "").toLowerCase().includes("edittext");

const getCenter = (n) => {
  if (Number.isFinite(Number(n?.cx)) && Number.isFinite(Number(n?.cy))) {
    return { cx: Math.round(Number(n.cx)), cy: Math.round(Number(n.cy)) };
  }
  const b = n?.bounds;
  if (!b) return null;
  const cx = Math.round((Number(b.left) + Number(b.right)) / 2);
  const cy = Math.round((Number(b.top) + Number(b.bottom)) / 2);
  return Number.isFinite(cx) && Number.isFinite(cy) && cx > 0 && cy > 0 ? { cx, cy } : null;
};

const tapNode = async (n) => {
  const c = getCenter(n);
  return c ? tapAt(c.cx, c.cy) : false;
};

const fetchTree = async () => {
  try {
    const raw = await getScreenTree();
    return Array.isArray(raw) ? raw.filter(isVisible) : [];
  } catch {
    return [];
  }
};

const isInPlayStore = (nodes) =>
  nodes.some((n) => String(n?.packageName || "").toLowerCase() === PLAY_STORE_PKG);

const findByLabels = (nodes, labels, { exactFirst = true } = {}) => {
  const normed = labels.map(norm);
  const hits = nodes.filter((n) => {
    if (!isVisible(n) || isEditNode(n) || !getCenter(n)) return false;
    const t = norm(nodeText(n));
    const d = norm(nodeDesc(n));
    const combined = `${t} ${d}`.trim();
    return combined.length > 0 && normed.some((q) => t === q || d === q || combined.includes(q));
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

/** Finds the top-right account/profile icon on the Play Store home screen. */
const findProfileIcon = (nodes) => {
  const candidates = nodes.filter((n) => {
    if (!isVisible(n) || isEditNode(n)) return false;
    const c = getCenter(n);
    if (!c || c.cy > 420) return false;
    const lbl = norm(nodeLabel(n));
    return lbl.length > 0 && PROFILE_HINTS.some((h) => lbl.includes(h));
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const ca = getCenter(a);
    const cb = getCenter(b);
    return (cb.cx - ca.cx) + (ca.cy - cb.cy) * 0.5;
  });
  return candidates[0];
};

const waitForPlayStore = async () => {
  for (let i = 0; i < 7; i += 1) {
    const nodes = await fetchTree();
    if (isInPlayStore(nodes)) return nodes;
    await nativeDelay(400);
  }
  return fetchTree();
};

const logStep = (step, action, detail = "") =>
  console.log(`[recipe:playstore:update] step=${step} action=${action}${detail ? ` ${detail}` : ""}`);

/**
 * PLAYSTORE_UPDATE_ALL (4-step real Play Store UI flow):
 * 1. Home screen → top-right profile icon
 * 2. Account sheet → "Manage apps & device"
 * 3. Overview tab → wait through "Checking for updates...", tap Updates / See details
 * 4. Downloads screen → tap "Update all" (or report up to date)
 */
export const runPlayStoreUpdateAll = async (_params = {}, options = {}) => {
  try {
    if (!(await isAccessibilityEnabled())) {
      return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Play Store" } };
    }

    let nodes = await fetchTree();
    // Do NOT re-launch if already inside Play Store (preserves open account sheet / Manage apps screen)
    if (!isInPlayStore(nodes) && !findByLabels(nodes, [...MANAGE_LABELS, ...UPDATE_ALL_LABELS, ...UPDATES_ROW_LABELS])) {
      logStep(0, "launch", `pkg=${PLAY_STORE_PKG}`);
      if (!(await launchAppByPackage(PLAY_STORE_PKG))) {
        return { ok: false, narrate: true, code: "APP_NOT_INSTALLED", context: { app: "Play Store" } };
      }
      await nativeDelay(900);
      nodes = await waitForPlayStore();
    } else {
      logStep(0, "resume_in_playstore", `nodes=${nodes.length}`);
    }

    let tappedProfile = false;
    let tappedManage = false;
    let tappedUpdatesRow = false;
    let emptyAfterProfile = 0;
    let visionTriedManage = false;

    for (let step = 1; step <= MAX_STEPS; step += 1) {
      if (!nodes.length) nodes = await fetchTree();
      if (!isSafeScreen(nodes)) {
        return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Play Store" } };
      }

      // Already updating? Exit cleanly with narration.
      const inProgress = findByLabels(nodes, IN_PROGRESS_LABELS);
      if (inProgress) {
        logStep(step, "already_updating", `"${nodeLabel(inProgress).slice(0, 40)}"`);
        return { ok: true, narrate: true, code: "UPDATES_IN_PROGRESS", context: { app: "Play Store" } };
      }

      // Step 4: Downloads screen — "All apps up to date" or "Update all"
      const updateAll = findByLabels(nodes, UPDATE_ALL_LABELS);
      if (updateAll) {
        logStep(step, "tap_update_all", `"${nodeLabel(updateAll).slice(0, 40)}"`);
        if (await tapNode(updateAll)) {
          return { ok: true, narrate: true, code: "STARTED_UPDATING", context: { app: "Play Store" } };
        }
      }

      const upToDate = findByLabels(nodes, UP_TO_DATE_LABELS);
      if (upToDate && (tappedUpdatesRow || step >= 4)) {
        logStep(step, "up_to_date", `"${nodeLabel(upToDate).slice(0, 40)}"`);
        return { ok: true, narrate: true, code: "ALREADY_UP_TO_DATE", context: { app: "Play Store" } };
      }

      // Step 3: Manage apps & device (Overview) — wait patiently if checking
      if (!tappedUpdatesRow && (tappedManage || findByLabels(nodes, ["see details", "updates available", "checking for updates", "check for updates"]))) {
        tappedManage = true;
        tappedProfile = true;
        const checking = findByLabels(nodes, CHECKING_LABELS);
        if (checking) {
          logStep(step, "wait_checking_updates", "polling_700ms");
          await nativeDelay(700);
          nodes = await fetchTree();
          continue;
        }
        const updatesRow = findByLabels(nodes, UPDATES_ROW_LABELS);
        if (updatesRow) {
          logStep(step, "tap_updates_row", `"${nodeLabel(updatesRow).slice(0, 40)}"`);
          if (await tapNode(updatesRow)) {
            tappedUpdatesRow = true;
            await nativeDelay(900);
            nodes = await fetchTree();
            continue;
          }
        }
      }

      // Step 2: Account sheet — "Manage apps & device" (cap empty-tree polls at 3 before vision fallback)
      if (!tappedManage) {
        const manage = findByLabels(nodes, MANAGE_LABELS);
        if (manage) {
          logStep(step, "tap_manage_apps", `"${nodeLabel(manage).slice(0, 40)}"`);
          if (await tapNode(manage)) {
            tappedProfile = true;
            tappedManage = true;
            await nativeDelay(1100);
            nodes = await fetchTree();
            continue;
          }
        }
        if (tappedProfile && nodes.length === 0) {
          emptyAfterProfile += 1;
          if (emptyAfterProfile >= 2 && !visionTriedManage) {
            visionTriedManage = true;
            logStep(step, "handoff_visual_task", `emptyAfterProfile=${emptyAfterProfile}`);
            const vTask = await runVisualTask({
              goal: "In Play Store, open Manage apps & device and tap Update all (or confirm all apps are up to date)",
              maxSteps: 10,
              callbacks: options?.callbacks || {},
            });
            return {
              ok: Boolean(vTask?.ok),
              narrate: !vTask?.narratedInLoop,
              narratedInLoop: Boolean(vTask?.narratedInLoop),
              code: vTask?.ok ? "STARTED_UPDATING" : "UPDATE_ALL_NOT_FOUND",
              message: vTask?.summary || "",
              context: { app: "Play Store", target: "Manage apps & device", via: "visual_task" },
            };
          }
        }
      }

      // Step 1: Home screen — top-right profile icon
      if (!tappedProfile) {
        const profile = findProfileIcon(nodes);
        if (profile) {
          logStep(step, "tap_profile", `"${nodeLabel(profile).slice(0, 40)}"`);
          if (await tapNode(profile)) {
            tappedProfile = true;
            await nativeDelay(1000);
            nodes = await fetchTree();
            continue;
          }
        }
      }

      logStep(step, "wait", "refreshing_screen_tree");
      if (tappedProfile) {
        const preview = nodes
          .map((n) => nodeLabel(n))
          .filter(Boolean)
          .slice(0, 15)
          .map((s) => `"${s.slice(0, 32)}"`)
          .join(", ");
        console.log(`[recipe:playstore:update] visible=[${preview}]`);
      }
      await nativeDelay(600);
      nodes = await fetchTree();
    }

    // Universal Visual Agent fallback (never abort on rigid recipe mismatch!)
    logStep(MAX_STEPS + 1, "handoff_universal_agent", `tappedManage=${tappedManage}`);
    const vTask = await runVisualTask({
      goal: !tappedManage
        ? "In Play Store, open profile menu or Manage apps & device, then tap Update all (or confirm all apps are up to date)"
        : "In Play Store, tap Updates available / See details and tap Update all (or confirm all apps are up to date)",
      maxSteps: 10,
      callbacks: options?.callbacks || {},
    });
    if (vTask?.ok) {
      return { ok: true, narrate: !vTask?.narratedInLoop, narratedInLoop: Boolean(vTask?.narratedInLoop), code: "STARTED_UPDATING", message: vTask?.summary || "", context: { app: "Play Store", via: "visual_task" } };
    }

    const beforeSig = getScreenSignature(nodes);
    const instruction = !tappedManage ? "Manage apps & device" : "Update all button";
    const vFallback = await locateAndTap(instruction, { verifyChange: true });
    const afterSig = vFallback?.ok ? getScreenSignature(await fetchTree()) : beforeSig;
    const changed = Boolean(vFallback?.ok) && (!beforeSig || !afterSig || afterSig !== beforeSig);
    console.log(`[recipe:playstore:update] vision_fallback instruction="${instruction}" ok=${Boolean(vFallback?.ok)} changed=${changed}`);
    if (changed) {
      return { ok: true, narrate: true, code: !tappedManage ? "OPENED_MANAGE_APPS" : "STARTED_UPDATING", context: { app: "Play Store", target: instruction } };
    }
    return {
      ok: false,
      narrate: !vTask?.narratedInLoop,
      narratedInLoop: Boolean(vTask?.narratedInLoop),
      code: "UPDATE_ALL_NOT_FOUND",
      message: vTask?.summary || "Update all option screen par nahi mila.",
      context: { app: "Play Store", target: "Update all" },
    };
  } catch (err) {
    console.warn("[recipe:playstore:update] error:", err?.message || String(err));
    return { ok: false, code: "UPDATE_ERROR", context: { app: "Play Store", detail: err?.message || "unknown" } };
  }
};
