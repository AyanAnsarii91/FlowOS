import {
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  nativeDelay,
  tapAt,
} from "../../../native/system/accessibility/accessibilityService";
import { performImeAction } from "../../../native/system/accessibility/skydiveControlService";
import { isSafeScreen, openUrlWithFallback } from "../../recipeUtils";
import { captureCompactShot, locateAndTap } from "../../../ai/visionClient";
import { runVisualTask } from "../../../visualAgent/visualActionLoop";
import { createStepTimer } from "../../../../utils/stepTimer";

const PLAY_STORE_PKG = "com.android.vending";
const MAX_WAIT_POLLS = 8;
const INSTALL_LABELS = ["install", "इंस्टॉल करें", "इंस्टॉल"];
const OPEN_LABELS = ["open", "play", "खोलें", "चलाएं"];
const UPDATE_LABELS = ["update", "अपडेट"];
const SPONSORED_RE = /\b(sponsored|ad)\b/i;

let pendingInstall = null;

export const setPendingInstall = (entry) => {
  pendingInstall = entry ? { ...entry, startedAt: entry.startedAt || Date.now() } : null;
  if (pendingInstall) {
    console.log(`[recipe:playstore] watching install app="${pendingInstall.appName}"`);
  }
};

export const getPendingInstall = () => pendingInstall;

export const clearPendingInstall = () => {
  pendingInstall = null;
};

const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/w/g, "v");

const nodeText = (n) => String(n?.text || "").trim();
const nodeDesc = (n) => String(n?.contentDescription || "").trim();
const nodeLabel = (n) => `${nodeText(n)} ${nodeDesc(n)}`.trim();
const isVisible = (n) => n && n.isVisibleToUser !== false;
const isEditNode = (n) =>
  Boolean(n?.isEditable) || String(n?.className || "").toLowerCase().includes("edittext");
const isTextNode = (n) => String(n?.className || "").toLowerCase().includes("textview");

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

const getTopY = (n) => (Number.isFinite(Number(n?.bounds?.top)) ? Number(n.bounds.top) : getCenter(n)?.cy || 0);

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

/** Returns Y-ranges belonging to Sponsored/Ad cards so they are skipped. */
const getSponsoredBands = (nodes) =>
  nodes
    .filter((n) => isVisible(n) && SPONSORED_RE.test(nodeLabel(n)))
    .map((n) => {
      const top = getTopY(n);
      return { minY: top - 60, maxY: top + 340 };
    });

const isInsideSponsoredBand = (n, bands) => {
  if (!bands.length) return false;
  const y = getCenter(n)?.cy ?? getTopY(n);
  return bands.some((b) => y >= b.minY && y <= b.maxY);
};

const findDetailActionButton = (nodes, labels, sponsoredBands = []) => {
  const normed = labels.map(norm);
  const matches = nodes.filter((n) => {
    if (!isVisible(n) || isEditNode(n) || !getCenter(n)) return false;
    if (getTopY(n) < 220) return false;
    if (isInsideSponsoredBand(n, sponsoredBands)) return false;
    const t = norm(nodeText(n));
    const d = norm(nodeDesc(n));
    const combined = `${t} ${d}`.trim();
    if (!combined || combined.includes("uninstall") || combined.includes("search") || combined.includes("google play")) {
      return false;
    }
    return normed.some((q) => t === q || d === q);
  });
  if (matches.length === 0) return null;
  // Prefer clickable container
  matches.sort((a, b) => (b.isClickable ? 1 : 0) - (a.isClickable ? 1 : 0));
  return matches[0];
};

const findMatchingAppCard = (nodes, appName, sponsoredBands) => {
  const q = norm(appName);
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  if (!q) return null;

  const eligible = nodes.filter((n) => {
    if (!isVisible(n) || isEditNode(n) || !getCenter(n)) return false;
    if (getTopY(n) < 180) return false; // Skip top search bar
    if (isInsideSponsoredBand(n, sponsoredBands)) return false;
    if (SPONSORED_RE.test(nodeLabel(n))) return false;
    const cls = String(n?.className || "").toLowerCase();
    if (cls.includes("imageview")) return false;
    return nodeLabel(n).length > 0;
  });

  let best = null;
  let bestScore = 0;
  for (const n of eligible) {
    const t = norm(nodeText(n));
    const d = norm(nodeDesc(n));
    const lbl = `${t} ${d}`.trim();
    if (INSTALL_LABELS.some((x) => t === norm(x)) || OPEN_LABELS.some((x) => t === norm(x))) continue;

    const isExact = t === q || d === q;
    const isPrefix = t.startsWith(q) || d.startsWith(q);
    const isPartial = lbl.includes(q);
    const hits = tokens.filter((tk) => lbl.includes(tk)).length;
    const isFuzzy =
      hits === tokens.length ||
      (tokens.length > 1 && hits >= 1 && tokens.some((tk) => tk.length >= 4 && lbl.includes(tk)));
    if (!isExact && !isPrefix && !isPartial && !isFuzzy) continue;

    let score = isExact ? 120 : isPrefix ? 95 : isPartial ? 70 : 40;
    if (isTextNode(n)) score += 20;
    if (nodeText(n).length > 0) score += 10;
    score -= Math.min(20, Math.floor(Math.max(0, (t || d).length - q.length) / 3));
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
};

const waitForPlayStore = async () => {
  for (let i = 0; i < MAX_WAIT_POLLS; i += 1) {
    const nodes = await fetchTree();
    if (isInPlayStore(nodes)) return nodes;
    await nativeDelay(400);
  }
  return fetchTree();
};

const handleActionButtons = async (nodes, appName, sponsoredBands = []) => {
  const openBtn = findDetailActionButton(nodes, OPEN_LABELS, sponsoredBands);
  if (openBtn) {
    console.log(`[recipe:playstore] Already installed ("${nodeLabel(openBtn)}")`);
    return { done: true, result: { ok: true, skipped: true, code: "ALREADY_INSTALLED", context: { app: "Play Store", appName } } };
  }
  const updateBtn = findDetailActionButton(nodes, UPDATE_LABELS, sponsoredBands);
  if (updateBtn) {
    console.log(`[recipe:playstore] Update available ("${nodeLabel(updateBtn)}")`);
    return { done: true, result: { ok: true, skipped: true, code: "APP_UPDATE_STARTED", context: { app: "Play Store", appName, availableOnly: true } } };
  }
  const installBtn = findDetailActionButton(nodes, INSTALL_LABELS, sponsoredBands);
  if (installBtn) {
    const tapped = await tapNode(installBtn);
    if (tapped) {
      setPendingInstall({ appName, startedAt: Date.now() });
      console.log(`[recipe:playstore] Tapped Install for "${appName}"`);
      return { done: true, result: { ok: true, code: "INSTALL_STARTED", context: { app: "Play Store", appName } } };
    }
  }
  return { done: false };
};

/**
 * PLAYSTORE_INSTALL recipe: background-safe getScreenTree() + nativeDelay() loop.
 * Skips Sponsored/Ad cards, opens the matching non-sponsored app detail page first,
 * then taps Install and records pendingInstall for onPackageInstalled completion tracking.
 */
export const runPlayStoreRecipe = async (params = {}) => {
  try {
    const timer = createStepTimer("playstore");
    const appName = String(params.appName || params.query || "").trim();
    if (!appName) return { ok: false, code: "APP_NOT_FOUND", context: { app: "Play Store", appName: "" } };

    // Fast path: if requested app + Install button are ALREADY visible on screen, tap directly (no re-search!)
    const accessOn = await isAccessibilityEnabled();
    if (accessOn) {
      const curNodes = await fetchTree();
      const checkMs = timer.mark().dt;
      if (isInPlayStore(curNodes)) {
        const curText = curNodes.map((n) => norm(nodeLabel(n))).join(" ");
        const firstTok = norm(appName).split(/\s+/)[0];
        if (firstTok && curText.includes(firstTok)) {
          const directCur = await handleActionButtons(curNodes, appName, getSponsoredBands(curNodes));
          console.log(`[recipe:playstore] check_current_screen_ms=${checkMs} direct_hit=${directCur.done} ${timer.mark().fmt}`);
          if (directCur.done) return directCur.result;
        }
      }
    }

    const encoded = encodeURIComponent(appName);
    console.log(`[recipe:playstore] Searching "${appName}" ${timer.mark().fmt}`);
    const opened = await openUrlWithFallback(
      `market://search?q=${encoded}&c=apps`,
      `https://play.google.com/store/search?q=${encoded}&c=apps`
    );
    console.log(`[recipe:playstore] search_intent_ms=${timer.mark().dt} ok=${opened} total=${timer.elapsed()}ms`);
    if (!opened) return { ok: false, code: "PLAYSTORE_ERROR", context: { app: "Play Store", appName, reason: "launch_failed" } };

    if (!accessOn) {
      return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Play Store", appName } };
    }

    await nativeDelay(700);
    let nodes = await waitForPlayStore();
    if (!isSafeScreen(nodes)) {
      return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Play Store", appName } };
    }

    // 1. Prefer opening the matching non-sponsored app's detail page first
    const sponsoredBands = getSponsoredBands(nodes);
    if (sponsoredBands.length > 0) {
      console.log(`[recipe:playstore] Skipping ${sponsoredBands.length} sponsored band(s)`);
    }
    const appCard = findMatchingAppCard(nodes, appName, sponsoredBands);
    if (!appCard && nodes.some(isEditNode)) {
      console.log("[recipe:playstore] Submitting search input via performImeAction()");
      await performImeAction();
      await nativeDelay(1100);
      nodes = await fetchTree();
    }
    const resolvedCard = appCard || findMatchingAppCard(nodes, appName, getSponsoredBands(nodes));
    if (resolvedCard) {
      console.log(`[recipe:playstore] Opening non-sponsored result "${nodeLabel(resolvedCard).slice(0, 48)}"`);
      await tapNode(resolvedCard);
      await nativeDelay(1300);
      for (let i = 0; i < 8; i += 1) {
        nodes = await fetchTree();
        if (!isSafeScreen(nodes)) {
          return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Play Store", appName } };
        }
        const btnSummary = nodes
          .filter((n) => /install|open|play|update|cancel|uninstall/i.test(nodeLabel(n)))
          .slice(0, 6)
          .map((n) => `"${nodeLabel(n).slice(0, 24)}"(c=${Boolean(n.isClickable)})`)
          .join(", ");
        console.log(`[recipe:playstore] detail_poll#${i + 1} detail_buttons=[${btnSummary}]`);
        const detailRes = await handleActionButtons(nodes, appName, getSponsoredBands(nodes));
        if (detailRes.done) return detailRes.result;
        await nativeDelay(500);
      }
    }

    // 2. Fallback: act on non-sponsored buttons visible directly in search results
    const directRes = await handleActionButtons(nodes, appName, getSponsoredBands(nodes));
    if (directRes.done) return directRes.result;

    // 3. Wait for non-blank loaded frame (>18KB), then hand off to visualActionLoop (no Stop-pill blind tap!)
    let loaded = false;
    for (let w = 0; w < 3; w += 1) {
      const f = await captureCompactShot({ maxAgeMs: 1200 });
      if (f?.ok && (Number(f.frameBytes) || 0) > 18000 && !f.isBlankOrBlack) {
        loaded = true;
        break;
      }
      await nativeDelay(600);
    }
    if (loaded) {
      const vTask = await runVisualTask({ goal: `Tap the Install button for ${appName} in Play Store`, maxSteps: 5 });
      if (vTask?.ok) {
        setPendingInstall({ appName, startedAt: Date.now() });
        return { ok: true, code: "INSTALL_STARTED", context: { app: "Play Store", appName } };
      }
    }
    const visionInstruction = "the main Install button for this app (ignore Sponsored, ads, and top Stop pill)";
    const vRes = loaded ? await locateAndTap(visionInstruction) : { ok: false, reason: "blank_loading_screen" };
    console.log(`[recipe:playstore] vision_fallback loaded=${loaded} ok=${Boolean(vRes?.ok)}`);
    if (vRes?.ok) {
      setPendingInstall({ appName, startedAt: Date.now() });
      return { ok: true, code: "INSTALL_STARTED", context: { app: "Play Store", appName } };
    }

    return { ok: false, code: "INSTALL_BUTTON_NOT_FOUND", context: { app: "Play Store", appName } };
  } catch (err) {
    console.warn("[recipe:playstore] error:", err?.message || String(err));
    return { ok: false, code: "PLAYSTORE_ERROR", context: { app: "Play Store", detail: err?.message || "unknown" } };
  }
};
