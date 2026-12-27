import { globalAction, nativeDelay, scroll } from "../../../../native/system/accessibility/accessibilityService";
import { sendControlFrame } from "../../../../native/voice/voiceService";
import { isSafeScreen } from "../../../recipeUtils";
import {
  describeActiveHint,
  ensureInstagramReady,
  fetchTree,
  finishIgHud,
  isDmOrInboxScreen,
  setIgHud,
} from "../igTreeHelpers";

const MAX_WATCH_CYCLES = 12;
const DEFAULT_POLL_MS = 2500;
const REPEATED_SIG_LIMIT = 2;

const watchState = {
  sessionActive: false,
  reelCount: 0,
  lastScrollAt: 0,
  lastSig: "",
  repeatCount: 0,
  runId: 0,
};

const stopWatchInternal = () => {
  watchState.sessionActive = false;
  watchState.runId += 1;
};

/**
 * Instagram Reels Watch & Back flow (Batch 2):
 * - reels_watch_start: bounded safe loop detecting repeated UI tree/caption signals
 * - reels_watch_stop: stops active watch loop immediately
 * - reels_back: navigates back to feed / previous screen
 */
export const runIgReelWatchFlow = async (params = {}) => {
  const op = String(params.op || "reels_watch_start").trim().toLowerCase();

  if (op === "reels_watch_stop") {
    stopWatchInternal();
    finishIgHud("Watch stopped");
    return {
      ok: true,
      code: "REEL_WATCH_STOPPED",
      context: { app: "Instagram", reelCount: watchState.reelCount },
    };
  }

  if (op === "reels_back") {
    stopWatchInternal();
    setIgHud("Returning to feed…");
    const ok = await globalAction("BACK");
    finishIgHud(ok ? "Returned" : "Failed");
    return {
      ok,
      code: ok ? "REELS_EXITED" : "INSTAGRAM_ERROR",
      context: { app: "Instagram", op },
    };
  }

  // reels_watch_start
  const autoBackOnEnd = Boolean(params.autoBackOnEnd);
  const pollMs = Math.min(Math.max(Number(params.pollMs) || DEFAULT_POLL_MS, 1500), 8000);
  const ready = await ensureInstagramReady();
  if (!ready.ok) {
    finishIgHud("Failed");
    return ready;
  }
  if (ready.accessibilityOff) {
    return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Instagram", op } };
  }

  stopWatchInternal();
  const myRunId = watchState.runId;
  watchState.sessionActive = true;
  watchState.reelCount = 0;
  watchState.lastSig = "";
  watchState.repeatCount = 0;
  watchState.lastScrollAt = Date.now();
  setIgHud("Watching reels…");

  // Run bounded background-safe watch loop without blocking the action response
  (async () => {
    for (let cycle = 1; cycle <= MAX_WATCH_CYCLES; cycle += 1) {
      await nativeDelay(pollMs);
      if (!watchState.sessionActive || watchState.runId !== myRunId) return;

      const nodes = await fetchTree();
      if (!isSafeScreen(nodes) || isDmOrInboxScreen(nodes)) {
        console.warn("[recipe:instagram:watch] paused — unsafe or DM screen");
        stopWatchInternal();
        finishIgHud("Watch paused");
        return;
      }

      const sig = describeActiveHint(nodes);
      if (sig && sig === watchState.lastSig) {
        watchState.repeatCount += 1;
      } else {
        watchState.lastSig = sig;
        watchState.repeatCount = 0;
        watchState.reelCount += 1;
      }

      if (watchState.repeatCount >= REPEATED_SIG_LIMIT) {
        console.log(`[recipe:instagram:watch] reel_end detected count=${watchState.reelCount} autoBack=${autoBackOnEnd}`);
        if (autoBackOnEnd) {
          stopWatchInternal();
          setIgHud("Returning to feed…");
          await globalAction("BACK");
          finishIgHud("Returned");
          return;
        }
        await sendControlFrame({
          type: "pending_action",
          pendingAction: {
            type: "REEL_END_PROMPT",
            reelCount: watchState.reelCount,
            ts: Date.now(),
          },
        });
        watchState.repeatCount = 0;
        setIgHud("Scroll next reel?", "idle", 4000);
        // Optional gentle nudge only if caller explicitly enabled auto-scroll
        if (params.autoScroll) {
          await scroll("down");
          watchState.lastScrollAt = Date.now();
        }
      }
    }
    stopWatchInternal();
    finishIgHud("Watch ended");
  })().catch((err) => {
    console.warn("[recipe:instagram:watch] error:", err?.message || String(err));
    stopWatchInternal();
  });

  return {
    ok: true,
    code: "REEL_WATCH_STARTED",
    context: { app: "Instagram", autoBackOnEnd, pollMs },
  };
};
