import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeAccessibility =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowAccessibility")
    : null;

/** Checks whether the FlowOS Accessibility Service is enabled on Android. */
export const isEnabled = async () => {
  if (!NativeAccessibility?.isEnabled) return false;
  try {
    return Boolean(await NativeAccessibility.isEnabled());
  } catch (err) {
    console.warn("[Accessibility] isEnabled error:", err?.message || String(err));
    return false;
  }
};

/** Opens Android Accessibility Settings so the user can enable FlowOS. */
export const openAccessibilitySettings = async () => {
  try {
    if (NativeAccessibility?.openAccessibilitySettings) {
      await NativeAccessibility.openAccessibilitySettings();
      return;
    }
    if (Platform.OS === "android") await Linking.openSettings();
  } catch (err) {
    console.warn("[Accessibility] openSettings error:", err?.message || String(err));
  }
};

/** Returns a lightweight parsed JSON array of visible interactive/text nodes. */
export const getScreenTree = async () => {
  if (!NativeAccessibility?.getScreenTree) return [];
  try {
    const raw = await NativeAccessibility.getScreenTree();
    return raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.warn("[Accessibility] getScreenTree error:", err?.message || String(err));
    return [];
  }
};

/** Dispatches a tap gesture at exact screen coordinates (px). */
export const tapAt = async (x, y) => {
  if (!NativeAccessibility?.tapAt) return false;
  try {
    return Boolean(await NativeAccessibility.tapAt(Number(x), Number(y)));
  } catch (err) {
    console.warn("[Accessibility] tapAt error:", err?.message || String(err));
    return false;
  }
};

/** Dispatches an arbitrary swipe gesture from (x1, y1) to (x2, y2). */
export const swipe = async (x1, y1, x2, y2, durationMs = 280) => {
  if (!NativeAccessibility?.swipe) return false;
  try {
    return Boolean(
      await NativeAccessibility.swipe(Number(x1), Number(y1), Number(x2), Number(y2), Number(durationMs))
    );
  } catch (err) {
    console.warn("[Accessibility] swipe error:", err?.message || String(err));
    return false;
  }
};

/** Scrolls "up", "down", "left", or "right" (ACTION_SCROLL_* with swipe fallback). */
export const scroll = async (direction = "down") => {
  if (!NativeAccessibility?.scroll) return false;
  try {
    return Boolean(await NativeAccessibility.scroll(String(direction || "down")));
  } catch (err) {
    console.warn("[Accessibility] scroll error:", err?.message || String(err));
    return false;
  }
};

/**
 * Clicks the first visible node matching any label or contentDescription.
 * Pass { skipEditable: true } to avoid tapping search bars/EditText inputs.
 */
export const clickButtonByText = async (labels = [], { skipEditable = false } = {}) => {
  if (!NativeAccessibility?.clickButtonByText) return false;
  if (!Array.isArray(labels) || labels.length === 0) return false;
  try {
    return Boolean(await NativeAccessibility.clickButtonByText(labels, Boolean(skipEditable)));
  } catch (err) {
    console.warn("[Accessibility] clickButtonByText error:", err?.message || String(err));
    return false;
  }
};

/** Types text into the currently focused (or first editable) node using ACTION_SET_TEXT. */
export const typeText = async (text = "") => {
  if (!NativeAccessibility?.typeText) return false;
  try {
    return Boolean(await NativeAccessibility.typeText(String(text)));
  } catch (err) {
    console.warn("[Accessibility] typeText error:", err?.message || String(err));
    return false;
  }
};

/**
 * Types text into a targeted editable node matched by viewIdResourceName (byViewId: true)
 * or by text/contentDescription/hint (byViewId: false). Falls back to focused/first editable.
 */
export const typeTextIntoTarget = async (text = "", target = null, { byViewId = false } = {}) => {
  if (!NativeAccessibility?.typeTextIntoTarget) return typeText(text);
  try {
    return Boolean(
      await NativeAccessibility.typeTextIntoTarget(
        String(text),
        target ? String(target) : null,
        Boolean(byViewId)
      )
    );
  } catch (err) {
    console.warn("[Accessibility] typeTextIntoTarget error:", err?.message || String(err));
    return false;
  }
};

/** Clicks the first node matching a viewIdResourceName (walks up parents for isClickable). */
export const clickByViewId = async (viewId) => {
  if (!NativeAccessibility?.clickByViewId || !viewId) return false;
  try {
    return Boolean(await NativeAccessibility.clickByViewId(String(viewId)));
  } catch (err) {
    console.warn("[Accessibility] clickByViewId error:", err?.message || String(err));
    return false;
  }
};

/** Performs ACTION_LONG_CLICK on a node matched by label/contentDescription or viewId. */
export const longClickNodeByLabelOrId = async (query, { isViewId = false } = {}) => {
  if (!NativeAccessibility?.longClickNodeByLabelOrId || !query) return false;
  try {
    return Boolean(await NativeAccessibility.longClickNodeByLabelOrId(String(query), Boolean(isViewId)));
  } catch (err) {
    console.warn("[Accessibility] longClickNodeByLabelOrId error:", err?.message || String(err));
    return false;
  }
};

/**
 * Executes a system global action:
 * "BACK" | "HOME" | "RECENTS" | "NOTIFICATIONS" | "QUICK_SETTINGS" | "POWER_DIALOG" | "SCREENSHOT"
 */
export const globalAction = async (action) => {
  if (!NativeAccessibility?.globalAction) return false;
  try {
    return Boolean(await NativeAccessibility.globalAction(String(action || "")));
  } catch (err) {
    console.warn("[Accessibility] globalAction error:", err?.message || String(err));
    return false;
  }
};

/** Launches any installed Android app cleanly by its package name. */
export const launchAppByPackage = async (packageName) => {
  if (!NativeAccessibility?.launchAppByPackage || !packageName) return false;
  try {
    return Boolean(await NativeAccessibility.launchAppByPackage(String(packageName)));
  } catch (err) {
    console.warn("[Accessibility] launchAppByPackage error:", err?.message || String(err));
    return false;
  }
};

/** Whether the universal native Handler step-runner is compiled in this build. */
export const hasAutomationRunner = () =>
  Boolean(NativeAccessibility?.runAutomationSteps);

/**
 * Background-safe delay powered by Android Handler(Looper.getMainLooper()).
 * Falls back to setTimeout on older builds or non-Android platforms.
 */
export const nativeDelay = async (ms = 300) => {
  const safeMs = Math.max(0, Math.min(30000, Number(ms) || 0));
  if (NativeAccessibility?.nativeDelay) {
    try {
      return Boolean(await NativeAccessibility.nativeDelay(safeMs));
    } catch (err) {
      console.warn("[Accessibility] nativeDelay error:", err?.message || String(err));
    }
  }
  await new Promise((resolve) => setTimeout(resolve, safeMs));
  return true;
};

/**
 * Executes a generic multi-step UI automation array on Android's main Handler loop
 * (completely independent of JS setTimeout / background throttling).
 * Resolves { ok, stepIndex, op, reason?, label?, pkg? }.
 */
export const runAutomationSteps = async (steps = []) => {
  if (!NativeAccessibility?.runAutomationSteps) {
    return { ok: false, stepIndex: -1, op: "init", reason: "native_method_unavailable" };
  }
  if (!Array.isArray(steps) || steps.length === 0) {
    return { ok: true, stepIndex: 0, op: "noop" };
  }
  try {
    const raw = await NativeAccessibility.runAutomationSteps(JSON.stringify(steps));
    return raw ? JSON.parse(raw) : { ok: false, stepIndex: -1, op: "init", reason: "empty_result" };
  } catch (err) {
    console.warn("[Accessibility] runAutomationSteps error:", err?.message || String(err));
    return { ok: false, stepIndex: -1, op: "init", reason: err?.message || "native_error" };
  }
};

/**
 * Places a direct phone call via ACTION_CALL if CALL_PHONE is granted,
 * otherwise falls back gracefully to ACTION_DIAL.
 * Resolves { ok, mode: "call" | "dial" | "none", reason? }.
 */
export const makePhoneCall = async (phoneNumber = "") => {
  const clean = String(phoneNumber || "").trim();
  if (!clean) return { ok: false, mode: "none", reason: "empty_number" };
  if (NativeAccessibility?.makePhoneCall) {
    try {
      const res = await NativeAccessibility.makePhoneCall(clean);
      return res && typeof res === "object" ? res : { ok: false, mode: "none", reason: "invalid_result" };
    } catch (err) {
      console.warn("[Accessibility] makePhoneCall error:", err?.message || String(err));
      return { ok: false, mode: "none", reason: err?.message || "native_error" };
    }
  }
  try {
    await Linking.openURL(`tel:${clean}`);
    return { ok: true, mode: "dial" };
  } catch (err) {
    return { ok: false, mode: "dial", reason: err?.message || "linking_failed" };
  }
};

/** Generic Android intent launcher (dialer, maps, camera, settings, URLs). */
export const launchIntent = async ({ action, uri = null, packageName = null } = {}) => {
  if (!action) return false;
  if (NativeAccessibility?.launchIntent) {
    try {
      return Boolean(
        await NativeAccessibility.launchIntent(
          String(action),
          uri ? String(uri) : null,
          packageName ? String(packageName) : null
        )
      );
    } catch (err) {
      console.warn("[Accessibility] launchIntent error:", err?.message || String(err));
      return false;
    }
  }
  if (uri) {
    try {
      await Linking.openURL(String(uri));
      return true;
    } catch {
      return false;
    }
  }
  return false;
};

/** Checks whether a package is installed on Android. Resolves { installed, label? }. */
export const isPackageInstalled = async (packageName = "") => {
  const clean = String(packageName || "").trim();
  if (!clean || !NativeAccessibility?.isPackageInstalled) return { installed: false };
  try {
    const res = await NativeAccessibility.isPackageInstalled(clean);
    return res && typeof res === "object" ? res : { installed: false };
  } catch (err) {
    console.warn("[Accessibility] isPackageInstalled error:", err?.message || String(err));
    return { installed: false };
  }
};

/**
 * Subscribes to OS-level app installs (Intent.ACTION_PACKAGE_ADDED).
 * Callback receives { packageName, label, isUpdate, timestamp }.
 * Returns an unsubscribe function (safe no-op on older builds / Expo Go).
 */
export const addPackageInstalledListener = (callback) => {
  if (!NativeAccessibility?.addListener || typeof callback !== "function") {
    return () => {};
  }
  try {
    const sub = NativeAccessibility.addListener("onPackageInstalled", callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};

/** Whether the native Handler-based delayed smart tapper is compiled in this build. */
export const hasDelayedSmartTap = () =>
  Boolean(NativeAccessibility?.performDelayedSmartTap);

/**
 * Runs a native Android Handler-based delayed tap loop (independent of JS timers).
 * Resolves { ok: true, label, x, y, attempt } or { ok: false, reason }.
 */
export const performDelayedSmartTap = async (
  targetPackage,
  queryKeywords = [],
  skipKeywords = [],
  initialDelayMs = 2000,
  maxAttempts = 8,
  intervalMs = 600
) => {
  if (!NativeAccessibility?.performDelayedSmartTap) {
    return { ok: false, reason: "native_method_unavailable" };
  }
  try {
    const res = await NativeAccessibility.performDelayedSmartTap(
      String(targetPackage),
      Array.isArray(queryKeywords) ? queryKeywords : [],
      Array.isArray(skipKeywords) ? skipKeywords : [],
      Number(initialDelayMs),
      Number(maxAttempts),
      Number(intervalMs)
    );
    return res && typeof res === "object" ? res : { ok: false, reason: "invalid_result" };
  } catch (err) {
    console.warn("[Accessibility] performDelayedSmartTap error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "native_error" };
  }
};

/** Guarded press-and-hold gesture at screen px (multi-image selection / context menus). */
export const longPressAt = async (x, y, holdMs = 600) => {
  if (!NativeAccessibility?.longPressAt) return { ok: false, reason: "native_method_unavailable" };
  try { return await NativeAccessibility.longPressAt(Number(x), Number(y), Number(holdMs)); }
  catch (err) { return { ok: false, reason: err?.message || "native_error" }; }
};

/** Guarded smooth drag gesture from (x1, y1) to (x2, y2). */
export const dragFromTo = async (x1, y1, x2, y2, durationMs = 450) => {
  if (!NativeAccessibility?.dragFromTo) return { ok: false, reason: "native_method_unavailable" };
  try { return await NativeAccessibility.dragFromTo(Number(x1), Number(y1), Number(x2), Number(y2), Number(durationMs)); }
  catch (err) { return { ok: false, reason: err?.message || "native_error" }; }
};

/** Guarded batch tap sequence (cancels immediately if user touches screen). */
export const batchTapSequence = async (points = [], delayMs = 220) => {
  if (!NativeAccessibility?.batchTapSequence || !Array.isArray(points) || !points.length) {
    return { ok: false, completedCount: 0, reason: "native_method_unavailable" };
  }
  try { return await NativeAccessibility.batchTapSequence(JSON.stringify(points), Number(delayMs)); }
  catch (err) { return { ok: false, completedCount: 0, reason: err?.message || "native_error" }; }
};

/** Clicks node directly by numeric nodeId or viewIdResourceName via ACTION_CLICK. */
export const clickNodeById = async (nodeId) => {
  if (!NativeAccessibility?.clickNodeById || (nodeId !== 0 && !nodeId)) return false;
  try { return Boolean(await NativeAccessibility.clickNodeById(String(nodeId))); }
  catch { return false; }
};
