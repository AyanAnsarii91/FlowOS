import { Dimensions } from "react-native";
import {
  clickButtonByText,
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  scroll,
  tapAt,
} from "../../../native/system/accessibility/accessibilityService";
import { isSafeScreen, openUrlWithFallback, sleep } from "../../recipeUtils";

const isOnReelsScreen = (nodes = []) =>
  nodes.some((n) => {
    const desc = `${n?.text || ""} ${n?.contentDescription || ""}`.toLowerCase();
    return desc.includes("audio") && desc.includes("reel") || desc.includes("remix this reel");
  });

/**
 * INSTAGRAM_REELS recipe: launch Instagram → detect if already on Reels →
 * tap Reels bottom tab if needed → scroll down `scrollCount` times.
 */
export const runInstagramRecipe = async (params = {}) => {
  const scrollCount = Math.min(Math.max(Number(params.scrollCount) || 1, 1), 10);
  console.log(`[recipe:instagram] Launching Instagram (scrollCount=${scrollCount})`);

  const launched =
    (await launchAppByPackage("com.instagram.android")) ||
    (await openUrlWithFallback("instagram://", "https://www.instagram.com"));
  if (!launched) return { ok: false, code: "INSTAGRAM_ERROR", context: { app: "Instagram", reason: "launch_failed" } };

  if (!(await isAccessibilityEnabled())) {
    console.log("[recipe:instagram] Accessibility off — app opened only");
    return { ok: true, code: "INSTAGRAM_OPENED", context: { app: "Instagram", reels: false } };
  }

  await sleep(2000);
  const nodes = await getScreenTree();
  if (!isSafeScreen(nodes)) return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };

  if (!isOnReelsScreen(nodes)) {
    const tapped = await clickButtonByText(["Reels", "reels"], { skipEditable: true });
    console.log(`[recipe:instagram] Reels tab click=${tapped}`);
    if (!tapped) {
      const { width, height } = Dimensions.get("window");
      await tapAt(Math.round(width * 0.7), Math.round(height * 0.94));
      console.log("[recipe:instagram] Used bottom-bar fallback tap");
    }
    await sleep(1000);
  }

  for (let i = 0; i < scrollCount; i += 1) {
    await scroll("down");
    console.log(`[recipe:instagram] Scrolled down (${i + 1}/${scrollCount})`);
    if (i < scrollCount - 1) await sleep(800);
  }
  return { ok: true, code: "INSTAGRAM_ACTION_DONE", context: { app: "Instagram", scrollCount } };
};
