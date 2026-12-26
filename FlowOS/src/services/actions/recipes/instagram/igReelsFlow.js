import { nativeDelay, scroll } from "../../../native/system/accessibilityService";
import { isSafeScreen } from "../../recipeUtils";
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
} from "./igTreeHelpers";

const REELS_TAB_LABELS = ["reels", "reel", "रील्स"];
const LIKE_LABELS = ["like", "double tap to like", "पसंद करें"];
let lastLikeAt = 0;
let lastScrollAt = 0;
const SCROLL_COOLDOWN_MS = 1200;

const isOnReelsScreen = (nodes = []) =>
  nodes.some((n) => {
    const lbl = norm(nodeLabel(n));
    return (lbl.includes("audio") && lbl.includes("reel")) || lbl.includes("remix this reel");
  });

const ensureReelsTab = async (nodes) => {
  if (isOnReelsScreen(nodes)) return true;
  if (isDmOrInboxScreen(nodes)) {
    console.warn("[recipe:instagram] ensureReelsTab aborted — currently on DM/Inbox screen");
    return false;
  }
  setIgHud("Opening Reels…");
  const tapped = await tapByLabelsOrVision(
    nodes,
    REELS_TAB_LABELS,
    "the Reels tab icon in the bottom Instagram navigation bar",
    { exactOnly: true, minYRatio: 0.8 }
  );
  if (tapped.ok) {
    await nativeDelay(850);
    return true;
  }
  return false;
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
    const totalStart = Date.now();
    let treeMs = 0;
    let tabMs = 0;
    let gestureMs = 0;

    setIgHud("Opening Instagram…");
    const readyStart = Date.now();
    const ready = await ensureInstagramReady();
    treeMs += Date.now() - readyStart;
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
      console.log(`[ig:timing] op=${op} tree_ms=${treeMs} tab_ms=${tabMs} gesture_ms=${gestureMs} total_ms=${Date.now() - totalStart}`);
      return liked.ok
        ? { ok: true, code: "INSTAGRAM_REEL_LIKED", context: { app: "Instagram", via: liked.via } }
        : { ok: false, code: "INSTAGRAM_CONTROL_NOT_FOUND", context: { app: "Instagram", target: "like" } };
    }

    // Open Reels tab if not already on Reels (never tap DM/Inbox/Share icons)
    const beforeOnReels = isOnReelsScreen(nodes);
    const beforeInDm = isDmOrInboxScreen(nodes);
    console.log(
      `[recipe:instagram] screen_guard phase=before onReels=${beforeOnReels} inDm=${beforeInDm} hint="${describeActiveHint(nodes)}"`
    );

    if (op === "reels_scroll" || op === "reels_next") {
      if (Date.now() - lastScrollAt < SCROLL_COOLDOWN_MS) {
        console.log("[recipe:instagram] scroll skipped (cooldown)");
        return { ok: true, skipped: true, code: "INSTAGRAM_ACTION_DONE", context: { app: "Instagram", op, skipped: true } };
      }
      if (beforeInDm) {
        console.warn("[recipe:instagram] screen_guard blocked scroll on DM/Inbox screen");
        finishIgHud("In DMs");
        return { ok: false, code: "INSTAGRAM_NOT_ON_REELS", context: { app: "Instagram", op, reason: "in_dm_screen" } };
      }
    }

    if (op === "reels" || !beforeOnReels) {
      const tabStart = Date.now();
      const onReels = await ensureReelsTab(nodes);
      tabMs += Date.now() - tabStart;
      if (!onReels) {
        finishIgHud("Not found");
        return { ok: false, code: "INSTAGRAM_CONTROL_NOT_FOUND", context: { app: "Instagram", target: "Reels tab" } };
      }
      const postTabTree = Date.now();
      nodes = await fetchTree();
      treeMs += Date.now() - postTabTree;
      if (!isSafeScreen(nodes)) {
        finishIgHud("Paused");
        return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
      }
      if (isDmOrInboxScreen(nodes)) {
        console.warn("[recipe:instagram] screen_guard aborted — drifted into DM/Inbox after tab tap");
        finishIgHud("Aborted");
        return { ok: false, code: "INSTAGRAM_NOT_ON_REELS", context: { app: "Instagram", op, reason: "dm_drift" } };
      }
    }

    if (op === "reels_open" && !params.scrollCount) {
      console.log(`[ig:timing] op=${op} tree_ms=${treeMs} tab_ms=${tabMs} gesture_ms=${gestureMs} total_ms=${Date.now() - totalStart}`);
      finishIgHud("Reels ready");
      return { ok: true, code: "INSTAGRAM_REELS_OPENED", context: { app: "Instagram" } };
    }

    lastScrollAt = Date.now();
    setIgHud(direction === "up" ? "Previous reel…" : "Scrolling reels…");
    const gStart = Date.now();
    for (let i = 0; i < scrollCount; i += 1) {
      await scroll(direction);
      console.log(`[recipe:instagram] scroll direction=${direction} (${i + 1}/${scrollCount})`);
      if (i < scrollCount - 1) await nativeDelay(750);
    }
    gestureMs += Date.now() - gStart;

    const afterStart = Date.now();
    const afterNodes = await fetchTree();
    treeMs += Date.now() - afterStart;
    console.log(
      `[recipe:instagram] screen_guard phase=after onReels=${isOnReelsScreen(afterNodes)} inDm=${isDmOrInboxScreen(afterNodes)} hint="${describeActiveHint(afterNodes)}"`
    );
    console.log(`[ig:timing] op=${op} tree_ms=${treeMs} tab_ms=${tabMs} gesture_ms=${gestureMs} total_ms=${Date.now() - totalStart}`);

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
