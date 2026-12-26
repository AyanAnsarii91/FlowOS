import { stopSpeaking } from "../services/audio/speechService";
import { scroll } from "../services/native/system/accessibilityService";

const SILENCE_REGEX = /\b(stop|pause|chup|quiet|ruko|shant)\b/i;
const SCROLL_DOWN_REGEX = /\b(scroll\s*down|next\s*reel|next\s*video|neeche|agla)\b/i;
const SCROLL_UP_REGEX = /\b(scroll\s*up|prev(?:ious)?\s*reel|upar|pichla)\b/i;

/**
 * Lightweight local keyword fast-path for instant (< 300ms) control commands.
 * Runs before TTS/heavy handlers so obvious commands feel immediate.
 */
export const tryLocalFastPath = async (transcript) => {
  const cleaned = String(transcript || "").trim();
  if (!cleaned) return { matched: false };

  if (SILENCE_REGEX.test(cleaned) && cleaned.split(/\s+/).length <= 4) {
    await stopSpeaking();
    console.log(`[fastPath] Instant silence/stop for "${cleaned}"`);
    return { matched: true, action: "LOCAL_STOP" };
  }

  if (SCROLL_DOWN_REGEX.test(cleaned) && cleaned.split(/\s+/).length <= 5) {
    await scroll("down");
    console.log(`[fastPath] Instant scroll down for "${cleaned}"`);
    return { matched: true, action: "LOCAL_SCROLL_DOWN" };
  }

  if (SCROLL_UP_REGEX.test(cleaned) && cleaned.split(/\s+/).length <= 5) {
    await scroll("up");
    console.log(`[fastPath] Instant scroll up for "${cleaned}"`);
    return { matched: true, action: "LOCAL_SCROLL_UP" };
  }

  return { matched: false };
};
