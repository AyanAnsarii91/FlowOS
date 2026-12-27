import { Linking } from "react-native";
import { getScreenTree, tapAt } from "../native/system/accessibility/accessibilityService";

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

const STRICT_WHATSAPP_SECURITY_KEYWORDS = [
  "enter upi pin",
  "upi pin",
  "enter pin",
  "verify pin",
  "two-step verification",
  "enter your password",
  "enter password",
  "cvv",
];

/**
 * Returns false if screen text indicates a sensitive screen (UPI, PIN, password, OTP, banking, payment).
 * Inside com.whatsapp, ignores normal chat preview snippets containing words like "pay"/"payment".
 */
export const isSafeScreen = (nodes = []) => {
  if (!Array.isArray(nodes) || nodes.length === 0) return true;
  const inWhatsapp = nodes.some((n) =>
    String(n?.packageName || "").toLowerCase().startsWith("com.whatsapp")
  );
  const keywords = inWhatsapp ? STRICT_WHATSAPP_SECURITY_KEYWORDS : SENSITIVE_KEYWORDS;

  for (const node of nodes) {
    if (node?.isPassword) {
      console.warn("[recipeUtils] Password field detected — halting automation safely.");
      return false;
    }
    const label = `${node?.text || ""} ${node?.contentDescription || ""}`.toLowerCase();
    if (keywords.some((kw) => label.includes(kw))) {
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

/**
 * Compact deterministic signature for before/after screen-change verification.
 */
export const getScreenSignature = (nodes = []) => {
  if (!Array.isArray(nodes) || nodes.length === 0) return "";
  const pkg = String(nodes.find((n) => n?.packageName)?.packageName || "").toLowerCase();
  const parts = [];
  for (const n of nodes) {
    if (!n || n.isVisibleToUser === false) continue;
    const lbl = `${n.text || ""}|${n.contentDescription || ""}`.trim().slice(0, 24);
    if (!lbl || lbl === "|") continue;
    const b = n.bounds ? `${Math.round(Number(n.bounds.top) / 20)}` : "";
    parts.push(`${lbl}@${b}`);
    if (parts.length >= 20) break;
  }
  return parts.length > 0 ? `${pkg}#${nodes.length}#${parts.join(";")}` : (pkg ? `${pkg}#${nodes.length}` : "");
};

const APP_ALIAS_GROUPS = [
  ["phonemaster", "phonemanager", "devicecare", "securitycenter"],
  ["files", "myfiles", "filesbygoogle", "filemanager"],
  ["gallery", "photos", "myphotos", "googlephotos", "colorosgallery", "oplusgallery", "oneplusgallery", "photosapp"],
  ["dialer", "phone", "contacts"],
  ["browser", "chrome", "internet"],
  ["playstore", "googleplay", "play"],
  ["calendar", "googlecalendar"],
  ["calculator", "calc"],
  ["messages", "sms", "googlemessages"],
];

const cleanToken = (raw = "") => String(raw || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const levenshtein = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
};

/**
 * Pure fuzzy installed-app matcher supporting aliases (e.g., "Phone Master" -> "Phone Manager",
 * "Files" -> "My Files"), prefix/substring, and edit distance <= 2.
 */
export const resolveFuzzyAppMatch = (rawName = "", installedApps = []) => {
  const token = cleanToken(rawName);
  if (!token || !Array.isArray(installedApps) || installedApps.length === 0) return null;
  const aliasSet = new Set([token]);
  for (const grp of APP_ALIAS_GROUPS) {
    if (grp.includes(token)) {
      grp.forEach((g) => aliasSet.add(g));
    }
  }

  let best = null;
  let bestScore = 0;
  for (const app of installedApps) {
    const lbl = cleanToken(app?.label);
    const pkg = cleanToken(app?.packageName);
    let score = 0;
    if (lbl === token || pkg === token) score = 100;
    else if (lbl && aliasSet.has(lbl)) score = 95;
    else if (lbl && [...aliasSet].some((a) => lbl.startsWith(a) || a.startsWith(lbl))) score = 82;
    else if (lbl && [...aliasSet].some((a) => lbl.includes(a) || (a.length >= 4 && a.includes(lbl)))) score = 68;
    else if (pkg && [...aliasSet].some((a) => a.length >= 4 && pkg.includes(a))) score = 50;
    else if (lbl && Math.abs(lbl.length - token.length) <= 2 && Math.min(lbl.length, token.length) >= 4) {
      const dist = levenshtein(token, lbl);
      if (dist <= 2) score = 64 - dist * 10;
    }
    if (score > bestScore) {
      bestScore = score;
      best = app;
    }
  }
  return bestScore >= 44 ? best : null;
};
