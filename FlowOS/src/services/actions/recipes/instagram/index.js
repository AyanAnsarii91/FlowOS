import { runIgReelsFlow } from "./flows/igReelsFlow";
import { runIgReelWatchFlow } from "./flows/igReelWatchFlow";
import { runIgStoryFlow, sendStoryReplyConfirmed } from "./flows/igStoryFlow";
import { publishInstagramConfirmed, runIgPublishFlow } from "./flows/igPublishFlow";
import { runIgAccountFlow } from "./flows/igAccountFlow";

export {
  runIgReelsFlow,
  runIgReelWatchFlow,
  runIgStoryFlow,
  sendStoryReplyConfirmed,
  runIgPublishFlow,
  publishInstagramConfirmed,
  runIgAccountFlow,
};

const REELS_OPS = new Set([
  "reels",
  "reels_open",
  "reels_scroll",
  "reels_next",
  "reels_prev",
  "reels_like",
  "like",
]);

const WATCH_OPS = new Set(["reels_watch_start", "reels_watch_stop", "reels_back"]);
const STORY_OPS = new Set(["story_open", "story_next", "story_prev", "story_like", "story_reply"]);
const PUBLISH_OPS = new Set(["publish_post", "publish_reel"]);
const ACCOUNT_OPS = new Set(["switch_account"]);

/**
 * Unified Instagram action router (keeps INSTAGRAM_REELS backward-compatible).
 */
export const runInstagramAction = async (params = {}) => {
  const op = String(params.op || "reels").trim().toLowerCase();

  if (REELS_OPS.has(op)) return runIgReelsFlow({ ...params, op });
  if (WATCH_OPS.has(op)) return runIgReelWatchFlow({ ...params, op });
  if (STORY_OPS.has(op)) return runIgStoryFlow({ ...params, op });
  if (PUBLISH_OPS.has(op)) return runIgPublishFlow({ ...params, op });
  if (ACCOUNT_OPS.has(op)) return runIgAccountFlow({ ...params, op });

  return {
    ok: false,
    code: "INSTAGRAM_OP_NOT_IMPLEMENTED",
    context: { app: "Instagram", op },
  };
};
