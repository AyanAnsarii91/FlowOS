import { Dimensions, PixelRatio } from "react-native";
import { globalAction, nativeDelay, swipe } from "../../../../native/system/accessibility/accessibilityService";
import { getScreenSignature, isSafeScreen } from "../../../recipeUtils";
import { createStepTimer } from "../../../../../utils/stepTimer";
import {
  describeActiveHint,
  ensureInstagramReady,
  fetchTree,
  finishIgHud,
  isDmOrInboxScreen,
  nodeLabel,
  norm,
  setIgHud,
  tapByLabelsOrVision,
} from "../igTreeHelpers";

const REELS_TAB_LABELS = ["reels", "reel", "रील्स"];
const LIKE_LABELS = ["like", "double tap to like", "पसंद करें"];
let lastLikeAt = 0;
let lastScrollAt = 0;
const SCROLL_COOLDOWN_MS = 1200;

const isOnReelsScreen = (nodes = []) => {
  if (!nodes.length || isDmOrInboxScreen(nodes)) return false;
  const labels = nodes.map((n) => norm(nodeLabel(n))).filter(Boolean);
  // Strictly reject Home feed / Stories tray
  if (labels.some((l) => l.includes("reels tray container") || l.includes("add to story") || l.includes("your story"))) {
    return false;
  }
  const hasStrongReel = labels.some(
    (l) =>
      (l.includes("audio") && l.includes("reel")) ||
      l.includes("remix this reel") ||
      l.includes("turn sound on") ||
      l.includes("turn sound off") ||
      l.includes("likes view likes") ||
      l.includes("use audio")
  );
  if (hasStrongReel) return true;
  const hasLike = labels.some((l) => l === "like" || l.includes("unlike") || l.includes("double tap to like"));
  const hasComment = labels.some((l) => l === "comment" || l.includes("comments"));
  const hasEngagementCount = labels.some((l) => /^\d+(?:\.\d+)?[kmb]$/.test(l));
  return hasLike && (hasComment || hasEngagementCount);
};

const ensureReelsTab = async (nodes, timer, budget) => {
  if (isOnReelsScreen(nodes)) return { ok: true, nodes };
  if (isDmOrInboxScreen(nodes)) {
    // Bounded recovery: press BACK once out of DM/Inbox, re-check tree, then tap Reels tab
    const recStart = timer.elapsed();
    console.warn("[recipe:instagram] ensureReelsTab detected DM/Inbox — attempting 1x BACK recovery");
    await globalAction("BACK");
    await nativeDelay(500);
    const recoveredNodes = await fetchTree(1800, { timer, budget, attempt: "back_recovery" });
    console.log(`[ig:timing] back_recovery_ms=${timer.elapsed() - recStart} onReels=${isOnReelsScreen(recoveredNodes)} inDm=${isDmOrInboxScreen(recoveredNodes)} total=${timer.elapsed()}ms`);
    if (isOnReelsScreen(recoveredNodes)) return { ok: true, nodes: recoveredNodes };
    if (isDmOrInboxScreen(recoveredNodes)) return { ok: false, nodes: recoveredNodes, reason: "dm_stuck" };
    nodes = recoveredNodes;
  }
  setIgHud("Opening Reels…");
  const tapStart = timer.elapsed();
  const tapped = await tapByLabelsOrVision(
    nodes,
    REELS_TAB_LABELS,
    null,
    { exactOnly: true, minYRatio: 0.82 }
  );
  console.log(`[ig:timing] tab_tap_ms=${timer.elapsed() - tapStart} ok=${tapped.ok} total=${timer.elapsed()}ms`);
  if (tapped.ok) {
    await nativeDelay(600);
    const recheckStart = timer.elapsed();
    let verifyNodes = await fetchTree(1800, { timer, budget, attempt: "post_tab" });
    if (verifyNodes.length === 0) {
      await nativeDelay(450);
      verifyNodes = await fetchTree(1800, { timer, budget, attempt: "post_tab_retry" });
    }
    const ok = isOnReelsScreen(verifyNodes) && !isDmOrInboxScreen(verifyNodes);
    console.log(`[ig:timing] post_tab_recheck_ms=${timer.elapsed() - recheckStart} onReels=${isOnReelsScreen(verifyNodes)} inDm=${isDmOrInboxScreen(verifyNodes)} ok=${ok} total=${timer.elapsed()}ms`);
    return { ok, nodes: verifyNodes };
  }
  return { ok: false, nodes, reason: "tab_not_found" };
};

/**
 * Modular Instagram Reels flow: openReels, scroll (up/down), next/prev, and like.
 * Zero hardcoded coordinates — uses UI-tree matching first + Vision fallback.
 */
export const runIgReelsFlow = async (params = {}) => {
  const op = String(params.op || "reels").trim().toLowerCase();
  const scrollCount = Math.min(Math.max(Number(params.scrollCount) || 1, 1), 10);
  const rawDir = String(params.direction || "down").trim().toLowerCase();
  const direction = op === "reels_prev" || rawDir === "up" ? "up" : "down";

  try {
    const timer = createStepTimer("ig");
    const treeBudget = { limitMs: 4500, usedMs: 0 };
    let treeMs = 0;
    let tabMs = 0;
    let gestureMs = 0;

    setIgHud("Opening Instagram…");
    const readyStart = timer.elapsed();
    const ready = await ensureInstagramReady();
    treeMs += timer.elapsed() - readyStart;
    if (!ready.ok) {
      finishIgHud("Failed");
      return ready;
    }
    if (ready.accessibilityOff) {
      finishIgHud("Opened");
      return { ok: true, code: "INSTAGRAM_OPENED", context: { app: "Instagram", reels: false } };
    }

    let nodes = ready.nodes;
    if (op === "reels_like" || op === "like") {
      if (Date.now() - lastLikeAt < 2000) {
        return { ok: true, skipped: true, code: "INSTAGRAM_ACTION_DONE", context: { app: "Instagram", op: "like", skipped: true } };
      }
      setIgHud("Liking reel…");
      const gStart = Date.now();
      const liked = await tapByLabelsOrVision(
        nodes,
        LIKE_LABELS,
        "the heart Like button on the right side of the Instagram Reel"
      );
      gestureMs += Date.now() - gStart;
      finishIgHud(liked.ok ? "Liked" : "Not found");
      if (liked.ok) lastLikeAt = Date.now();
      console.log(`[ig:timing] op=${op} tree_ms=${treeMs} tab_ms=${tabMs} gesture_ms=${gestureMs} total=${timer.elapsed()}ms`);
      return liked.ok
        ? { ok: true, code: "INSTAGRAM_REEL_LIKED", context: { app: "Instagram", via: liked.via } }
        : { ok: false, code: "INSTAGRAM_CONTROL_NOT_FOUND", context: { app: "Instagram", target: "like" } };
    }

    // Open Reels tab if not already on Reels (never tap DM/Inbox/Share icons)
    const beforeOnReels = isOnReelsScreen(nodes);
    const beforeInDm = isDmOrInboxScreen(nodes);
    console.log(
      `[recipe:instagram] screen_guard phase=before onReels=${beforeOnReels} inDm=${beforeInDm} hint="${describeActiveHint(nodes)}" total=${timer.elapsed()}ms`
    );

    if (op === "reels_scroll" || op === "reels_next") {
      if (Date.now() - lastScrollAt < SCROLL_COOLDOWN_MS) {
        console.log("[recipe:instagram] scroll skipped (cooldown)");
        return { ok: true, skipped: true, code: "INSTAGRAM_ACTION_DONE", context: { app: "Instagram", op, skipped: true } };
      }
    }

    if (nodes.length === 0) {
      // Cold-open screen still rendering — wait briefly before checking tab
      await nativeDelay(450);
      nodes = await fetchTree(1800, { timer, budget: treeBudget, attempt: "cold_open_retry" });
    }
    if (op === "reels" || !beforeOnReels) {
      const tabStart = timer.elapsed();
      const tabRes = await ensureReelsTab(nodes, timer, treeBudget);
      tabMs += timer.elapsed() - tabStart;
      nodes = tabRes.nodes || nodes;
      if (!isSafeScreen(nodes)) {
        finishIgHud("Paused");
        return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
      }
      if (!tabRes.ok || !isOnReelsScreen(nodes) || isDmOrInboxScreen(nodes)) {
        const reason = isDmOrInboxScreen(nodes) ? "dm_drift" : tabRes.reason || "wrong_tab";
        console.warn(`[recipe:instagram] screen_guard aborted — ${reason} budget_used=${treeBudget.usedMs}ms total=${timer.elapsed()}ms`);
        finishIgHud(reason === "dm_drift" ? "In DMs" : "Wrong tab");
        return {
          ok: false,
          code: reason === "dm_drift" ? "INSTAGRAM_NOT_ON_REELS" : "INSTAGRAM_WRONG_TAB",
          context: { app: "Instagram", op, inInstagram: true, reason },
        };
      }
    }

    if (op === "reels_open" && !params.scrollCount) {
      console.log(`[ig:timing] op=${op} tree_ms=${treeMs} tab_ms=${tabMs} gesture_ms=${gestureMs} total=${timer.elapsed()}ms`);
      finishIgHud("Reels ready");
      return { ok: true, code: "INSTAGRAM_REELS_OPENED", context: { app: "Instagram" } };
    }

    // Strict post-tab guard: NEVER scroll unless confirmed on Reels
    if (!isOnReelsScreen(nodes) || isDmOrInboxScreen(nodes)) {
      finishIgHud("Wrong tab");
      return { ok: false, code: "INSTAGRAM_WRONG_TAB", context: { app: "Instagram", op, inInstagram: true } };
    }

    lastScrollAt = Date.now();
    setIgHud(direction === "up" ? "Previous reel…" : "Scrolling reels…");
    const dim = Dimensions.get("screen");
    const base = dim?.width > 0 && dim?.height > 0 ? dim : Dimensions.get("window");
    const scale = Number(PixelRatio.get?.() || base?.scale || 1) || 1;
    const sw = Math.round((base?.width || 412) * scale);
    const sh = Math.round((base?.height || 915) * scale);
    const cx = Math.round(sw * 0.5);
    const startY = Math.round(sh * (direction === "up" ? 0.28 : 0.72));
    const endY = Math.round(sh * (direction === "up" ? 0.72 : 0.28));
    const durMs = 260;

    const beforeSig = getScreenSignature(nodes);
    const gStart = timer.elapsed();
    for (let i = 0; i < scrollCount; i += 1) {
      // Strictly vertical swipe in physical px inside center viewport (never horizontal tab ViewPager)
      await swipe(cx, startY, cx, endY, durMs);
      console.log(
        `[recipe:instagram] scroll scroll_mode=vertical_swipe screen=${sw}x${sh} scale=${scale.toFixed(2)} direction=${direction} coords=(${cx},${startY}->${cx},${endY},dur=${durMs}ms) (${i + 1}/${scrollCount}) dt=${timer.elapsed() - gStart}ms total=${timer.elapsed()}ms`
      );
      if (i < scrollCount - 1) await nativeDelay(750);
    }
    gestureMs += timer.elapsed() - gStart;

    const afterStart = timer.elapsed();
    const afterNodes = await fetchTree(1800, { timer, budget: treeBudget, attempt: "post_scroll" });
    const afterSig = getScreenSignature(afterNodes);
    const changed = !beforeSig || !afterSig || afterSig !== beforeSig;
    treeMs += timer.elapsed() - afterStart;
    console.log(
      `[recipe:instagram] screen_guard phase=after onReels=${isOnReelsScreen(afterNodes)} inDm=${isDmOrInboxScreen(afterNodes)} changed=${changed} hint="${describeActiveHint(afterNodes)}" post_scroll_guard_ms=${timer.elapsed() - afterStart} total=${timer.elapsed()}ms`
    );
    console.log(`[ig:timing] op=${op} tree_ms=${treeMs} tab_ms=${tabMs} gesture_ms=${gestureMs} budget_used=${treeBudget.usedMs}ms total=${timer.elapsed()}ms`);

    if (!changed) {
      finishIgHud("Unchanged");
      return {
        ok: false,
        code: "INSTAGRAM_SCREEN_UNCHANGED",
        context: { app: "Instagram", op, direction, scrollCount },
      };
    }

    finishIgHud("Done");
    return {
      ok: true,
      code: "INSTAGRAM_ACTION_DONE",
      context: { app: "Instagram", op, direction, scrollCount },
    };
  } catch (err) {
    finishIgHud("Failed");
    console.warn("[recipe:instagram] error:", err?.message || String(err));
    return { ok: false, code: "INSTAGRAM_ERROR", context: { app: "Instagram", reason: err?.message || "unknown_error" } };
  }
};
