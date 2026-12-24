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
