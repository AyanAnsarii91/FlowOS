import {
  getScreenTree,
  hasDelayedSmartTap,
  isEnabled as isAccessibilityEnabled,
  performDelayedSmartTap,
} from "../../../native/system/accessibility/accessibilityService";
import { openUrlWithFallback, sleep, tapNodeCenter } from "../../recipeUtils";

const YT_PACKAGE = "com.google.android.youtube";
const SKIP_TERMS = [
  "did you mean",
  "sponsored",
  "ad",
  "shorts",
  "youtube premium",
  "google ai pro",
  "two premium plans",
  "flowos",
  "orb",
];
const FLOWOS_UI_TERMS = ["flowos", "orb", "state speaking", "state listening"];

const isFlowOsForeground = (nodes = []) =>
  Array.isArray(nodes) &&
  nodes.some((n) => {
    const label = `${n?.text || ""} ${n?.contentDescription || ""}`.toLowerCase();
    return FLOWOS_UI_TERMS.some((term) => label.includes(term));
  });

const matchesSkipList = (label) => {
  const lower = label.toLowerCase();
  return SKIP_TERMS.some((term) => (term === "ad" ? /\bad\b/.test(lower) : lower.includes(term)));
};

const AD_WAIT_TERMS = ["skip ad", "skip", "sponsored", "ad "];

const hasPreRollAdIndicator = (nodes = []) =>
  Array.isArray(nodes) &&
  nodes.some((n) => {
    const lbl = `${n?.text || ""} ${n?.contentDescription || ""}`.toLowerCase();
    return AD_WAIT_TERMS.some((term) => (term === "ad " ? /\bad\b/.test(lbl) : lbl.includes(term)));
  });

const findRealVideoNode = (nodes) => {
  if (!Array.isArray(nodes)) return null;
  return nodes.find((n) => {
    if (!n || n.isEditable || !n.isClickable || !n.bounds) return false;
    const rawLabel = String(n.text || n.contentDescription || "").trim();
    if (rawLabel.length <= 12 || matchesSkipList(rawLabel)) return false;
    const top = Number(n.bounds.top);
    const height = Number(n.bounds.bottom) - top;
    return top > 350 && height > 120;
  }) || null;
};

/**
 * PLAY_YOUTUBE recipe: prefers native Kotlin performDelayedSmartTap (runs even when
 * JS thread is throttled), falling back to JS polling on older builds.
 */
export const runYoutubeRecipe = async (params = {}) => {
  const query = String(params.query || "").trim();
  if (!query) return { ok: false, code: "YOUTUBE_ERROR", context: { app: "YouTube", reason: "missing_query" } };

  const encoded = encodeURIComponent(query);
  console.log(`[recipe:youtube] Searching "${query}"`);
  const opened = await openUrlWithFallback(
    `vnd.youtube://results?search_query=${encoded}`,
    `https://www.youtube.com/results?search_query=${encoded}`
  );
  if (!opened) return { ok: false, code: "YOUTUBE_ERROR", context: { app: "YouTube", query, reason: "launch_failed" } };

  if (!(await isAccessibilityEnabled())) {
    console.log("[recipe:youtube] Accessibility off — search opened only");
    return { ok: true, code: "YOUTUBE_SEARCHED", context: { app: "YouTube", query } };
  }

  // Preferred native path (immune to JS background throttling)
  if (hasDelayedSmartTap()) {
    const queryKeywords = query.split(/\s+/).filter((w) => w.length >= 2);
    const nativeRes = await performDelayedSmartTap(YT_PACKAGE, queryKeywords, SKIP_TERMS, 2000, 8, 600);
    console.log(`[recipe:youtube] native result:`, JSON.stringify(nativeRes));
    if (nativeRes?.ok) {
      return { ok: true, code: "YOUTUBE_PLAYING", context: { app: "YouTube", query } };
    }
    return { ok: false, code: "YOUTUBE_NOT_FOUND", context: { app: "YouTube", query, reason: nativeRes?.reason || "not_found" } };
  }

  // JS fallback for older builds without performDelayedSmartTap
  await sleep(2200);
  let lastWasFlowOs = false;
  let adWaits = 0;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const nodes = await getScreenTree();
    if (isFlowOsForeground(nodes)) {
      lastWasFlowOs = true;
      console.log(`[recipe:youtube] waiting for YouTube foreground... (attempt=${attempt})`);
      if (attempt < 8) await sleep(600);
      continue;
    }
    lastWasFlowOs = false;
    const node = findRealVideoNode(nodes);
    if (node) {
      const label = String(node.text || node.contentDescription || "").trim().slice(0, 40);
      const { ok, cx, cy } = await tapNodeCenter(node);
      if (ok) {
        console.log(`[recipe:youtube] js fallback tapped="${label}" at (${cx}, ${cy})`);
        return { ok: true, code: "YOUTUBE_PLAYING", context: { app: "YouTube", query } };
      }
    }
    if (hasPreRollAdIndicator(nodes) && adWaits < 3) {
      adWaits += 1;
      console.log(`[recipe:youtube] waiting past Sponsored/Ad indicator (${adWaits}/3)`);
      await sleep(700);
      continue;
    }
    if (attempt < 8) await sleep(600);
  }

  if (lastWasFlowOs) {
    console.warn("[recipe:youtube] Aborted fallback tap — FlowOS UI still in foreground");
    return { ok: false, code: "YOUTUBE_ERROR", context: { app: "YouTube", query, reason: "foreground_timeout" } };
  }

  return { ok: false, code: "YOUTUBE_NOT_FOUND", context: { app: "YouTube", query, reason: "no_video_node_after_ad_wait" } };
};
