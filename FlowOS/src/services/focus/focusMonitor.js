import * as Notifications from "expo-notifications";
import { globalAction, isEnabled as isAccessibilityEnabled } from "../native/system/accessibility/accessibilityService";
import { addUserUnlockListener, startContextWatch } from "../native/system/telemetry/contextService";
import { getForegroundAppFallback } from "../native/system/telemetry/usageStatsService";
import { canDrawOverlays, showStatusPill } from "../native/ui/skydiveExtrasService";
import { speakLocalOffline } from "../offline/voice/localTtsService";
import {
  getActiveElapsedSec,
  getFocusStoreSnapshot,
  getPackageLabel,
  isQuietHours,
  logDistractionEvent,
} from "./focusStore";

const POLL_INTERVAL_MS = 9000; // 9s battery-safe check ONLY during active focus block
const STALE_USAGE_MS = 180000; // Guard against INTERVAL_DAILY stale lastTimeUsed
const IGNORE_FRAGMENTS = ["com.ayan.flowos", "launcher", "trebuchet", "home", "systemui", "android.settings", "inputmethod"];

let pollTimer = null;
let unlockUnsub = null;
let currentDistractionPkg = "";
let distractionSinceMs = 0;
let lastEscalatedTier = 0;
let lastCooldownByPkg = new Map();
let activeNudgePill = "";
let nudgeClearTimer = null;

const isIgnoredPackage = (pkg = "") => {
  const low = String(pkg || "").toLowerCase();
  if (!low) return true;
  return IGNORE_FRAGMENTS.some((f) => low.includes(f));
};

/**
 * Overlay pill priority export for useOverlaySync.js:
 * Voice > PalmShare > FocusMate Nudge > FocusMate Timer
 */
export const getFocusOverlayPill = () => {
  const store = getFocusStoreSnapshot();
  if (activeNudgePill) {
    return { text: activeNudgePill.slice(0, 36), priority: "nudge" };
  }
  const ab = store.activeBlock;
  if (ab && ab.status === "active") {
    const mins = Math.floor(getActiveElapsedSec(ab) / 60);
    const secs = getActiveElapsedSec(ab) % 60;
    return {
      text: `Focus · ${mins}:${String(secs).padStart(2, "0")}`,
      priority: "timer",
    };
  }
  return null;
};

const showNudgePill = async (text, ttlMs = 8000) => {
  activeNudgePill = text;
  if (nudgeClearTimer) clearTimeout(nudgeClearTimer);
  nudgeClearTimer = setTimeout(() => { activeNudgePill = ""; }, ttlMs);
  try {
    const allowed = await canDrawOverlays();
    if (Boolean(allowed?.granted ?? allowed)) {
      await showStatusPill(text.slice(0, 36));
    }
  } catch { /* safe ignore */ }
};

const sendReminderNotif = async (title, body) => {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true },
      trigger: null,
    });
  } catch { /* safe ignore */ }
};

const triggerEscalation = async ({ tier, pkg, blockTitle, rules, isTest = false }) => {
  const appLabel = getPackageLabel(pkg);
  const msg = `FocusMate: You're on ${appLabel}. Return to ${blockTitle}.`;

  if (!isTest) {
    await logDistractionEvent({
      packageName: pkg,
      durationSec: Math.round((Date.now() - distractionSinceMs) / 1000),
      tier,
      action: "nudged",
    });
  }

  // Tier 1: Overlay Pill (always)
  await showNudgePill(`FocusMate · ${blockTitle} · Leave ${appLabel}`, 10000);

  // Tier 2: Short local voice nudge (gemini_calls = 0)
  if (tier >= 2 && rules.escalationMode !== "pill_only") {
    try {
      await speakLocalOffline(msg, { emotion: "gentle" });
    } catch { /* non-fatal */ }
  }

  // Tier 3: Cooldown-gated notification
  if (tier >= 3 && rules.escalationMode === "notification") {
    await sendReminderNotif(`Back to ${blockTitle}`, `${appLabel} opened during your focus block.`);
  }

  // Opt-in Strict Coach (OFF by default, requires Accessibility disclosure)
  if (!isTest && tier >= 2 && rules.coachMode === "strict") {
    try {
      const enabled = await isAccessibilityEnabled();
      if (enabled) await globalAction("home");
    } catch { /* safe ignore */ }
  }
};

export const triggerTestNudge = async () => {
  const store = getFocusStoreSnapshot();
  await triggerEscalation({
    tier: 2,
    pkg: store.rules.distractingApps?.[0] || "com.instagram.android",
    blockTitle: store.activeBlock?.title || "Deep Work",
    rules: store.rules,
    isTest: true,
  });
};

const checkOnce = async () => {
  const store = getFocusStoreSnapshot();
  const ab = store.activeBlock;
  if (!ab || ab.status !== "active") return;
  if (ab.snoozeUntilMs && Date.now() < ab.snoozeUntilMs) return;
  if (isQuietHours(new Date(), store.rules)) return;

  const fg = await getForegroundAppFallback();
  if (!fg?.ok || !fg.packageName) return;

  const now = Date.now();
  const lastUsed = Number(fg.lastTimeUsed) || 0;
  // Guard against INTERVAL_DAILY stale lastTimeUsed entries
  const isFresh = lastUsed > 0 && lastUsed >= ab.startedAt - 2000 && (now - lastUsed) <= STALE_USAGE_MS;
  if (!isFresh) return;

  const pkg = fg.packageName;
  const distracting = (store.rules.distractingApps || []).includes(pkg);
  if (isIgnoredPackage(pkg) || !distracting) {
    currentDistractionPkg = "";
    distractionSinceMs = 0;
    lastEscalatedTier = 0;
    return;
  }

  const cooldownMs = Math.max(1, Number(store.rules.cooldownMin) || 4) * 60000;
  const lastAlert = lastCooldownByPkg.get(pkg) || 0;
  if (lastAlert && now - lastAlert < cooldownMs && lastEscalatedTier >= 3) return;

  if (currentDistractionPkg !== pkg) {
    currentDistractionPkg = pkg;
    distractionSinceMs = now;
    lastEscalatedTier = 0;
  }

  const dwellSec = (now - distractionSinceMs) / 1000;
  const graceSec = Math.max(5, Number(store.rules.gracePeriodSec) || 15);
  let targetTier = 0;
  if (dwellSec >= graceSec + 60) targetTier = 3;
  else if (dwellSec >= graceSec + 30) targetTier = 2;
  else if (dwellSec >= graceSec) targetTier = 1;

  if (targetTier > lastEscalatedTier) {
    lastEscalatedTier = targetTier;
    if (targetTier >= 2) lastCooldownByPkg.set(pkg, now);
    await triggerEscalation({ tier: targetTier, pkg, blockTitle: ab.title, rules: store.rules });
  }
};

/**
 * Starts the battery-safe 9s monitor. Intentionally stays active while
 * AppState === "background" during an active (non-paused/non-snoozed) focus block.
 */
export const startFocusMonitor = () => {
  if (pollTimer) return;
  try { startContextWatch(); } catch { /* safe ignore */ }
  unlockUnsub = addUserUnlockListener(() => { checkOnce().catch(() => {}); });
  checkOnce().catch(() => {});
  pollTimer = setInterval(() => { checkOnce().catch(() => {}); }, POLL_INTERVAL_MS);
};

export const stopFocusMonitor = () => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (unlockUnsub) {
    try { unlockUnsub(); } catch { /* safe ignore */ }
    unlockUnsub = null;
  }
  if (nudgeClearTimer) {
    clearTimeout(nudgeClearTimer);
    nudgeClearTimer = null;
  }
  activeNudgePill = "";
  currentDistractionPkg = "";
  distractionSinceMs = 0;
  lastEscalatedTier = 0;
};
