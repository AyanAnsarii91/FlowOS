import { Linking } from "react-native";
import { getScreenTree, tapAt } from "../native/accessibilityService";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SENSITIVE_KEYWORDS = [
  "upi",
  "enter pin",
  "upi pin",
  "password",
  "passcode",
  "otp",
  "cvv",
  "card number",
  "net banking",
  "bank account",
  "confirm payment",
  "pay now",
  "checkout",
];

/**
 * Returns false if screen text indicates a sensitive screen (UPI, PIN, password, OTP, banking, payment).
 */
export const isSafeScreen = (nodes = []) => {
  if (!Array.isArray(nodes) || nodes.length === 0) return true;
  for (const node of nodes) {
    const label = `${node?.text || ""} ${node?.contentDescription || ""}`.toLowerCase();
    if (SENSITIVE_KEYWORDS.some((kw) => label.includes(kw))) {
      console.warn("[recipeUtils] Sensitive screen detected — halting automation safely.");
      return false;
    }
  }
  return true;
};

/**
 * Polls getScreenTree() until predicate(nodes) returns a truthy node/result or timeout hits.
 */
export const waitForNode = async (
  predicate,
  { timeoutMs = 6000, intervalMs = 400 } = {}
) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const nodes = await getScreenTree();
    if (!isSafeScreen(nodes)) {
      return { node: null, nodes, unsafe: true };
    }
    const match = predicate(nodes);
    if (match) {
      return { node: match, nodes, unsafe: false };
    }
    if (Date.now() + intervalMs > deadline) break;
    await sleep(intervalMs);
  }
  return { node: null, nodes: [], unsafe: false };
};

/**
 * Creates a simple in-memory deduplication guard with a cooldown window.
 */
export const createDedupeGuard = (windowMs = 60000) => {
  const seen = new Map();
  return {
    shouldSkip(key) {
      const now = Date.now();
      const prev = seen.get(key) || 0;
      if (now - prev < windowMs) return true;
      seen.set(key, now);
      if (seen.size > 100) {
        for (const [k, ts] of seen) {
          if (now - ts > windowMs) seen.delete(k);
        }
      }
      return false;
    },
  };
};

/**
 * Computes center (cx, cy) from node.bounds and calls tapAt(cx, cy).
 */
export const tapNodeCenter = async (node) => {
  if (!node?.bounds) return { ok: false, cx: 0, cy: 0 };
  const cx = Math.round((Number(node.bounds.left) + Number(node.bounds.right)) / 2);
  const cy = Math.round((Number(node.bounds.top) + Number(node.bounds.bottom)) / 2);
  const ok = await tapAt(cx, cy);
  return { ok, cx, cy };
};

/**
 * Opens a primary URL/deep link with an optional HTTPS fallback.
 */
export const openUrlWithFallback = async (primaryUrl, fallbackUrl = null) => {
  try {
    await Linking.openURL(primaryUrl);
    return true;
  } catch (err) {
    console.warn(`[recipeUtils] Failed to open "${primaryUrl}":`, err?.message);
    if (fallbackUrl) {
      try {
        await Linking.openURL(fallbackUrl);
        return true;
      } catch (fErr) {
        console.warn(`[recipeUtils] Fallback failed "${fallbackUrl}":`, fErr?.message);
      }
    }
    return false;
  }
};
