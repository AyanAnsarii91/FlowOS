import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeAccessibility =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowAccessibility")
    : null;

/**
 * Checks whether the FlowOS Accessibility Service is enabled on Android.
 */
export const isEnabled = async () => {
  if (!NativeAccessibility?.isEnabled) return false;
  try {
    return Boolean(await NativeAccessibility.isEnabled());
  } catch (err) {
    console.warn("[Accessibility] isEnabled error:", err?.message || String(err));
    return false;
  }
};

/**
 * Opens Android Accessibility Settings so the user can enable FlowOS.
 */
export const openAccessibilitySettings = async () => {
  try {
    if (NativeAccessibility?.openAccessibilitySettings) {
      await NativeAccessibility.openAccessibilitySettings();
      return;
    }
    if (Platform.OS === "android") {
      await Linking.openSettings();
    }
  } catch (err) {
    console.warn("[Accessibility] openSettings error:", err?.message || String(err));
  }
};

/**
 * Performs a vertical swipe gesture ("up" or "down") using AccessibilityService.
 */
export const scroll = async (direction = "down") => {
  if (!NativeAccessibility?.scroll) return false;
  try {
    return Boolean(await NativeAccessibility.scroll(direction));
  } catch (err) {
    console.warn("[Accessibility] scroll error:", err?.message || String(err));
    return false;
  }
};

/**
 * Searches the active window for a button matching any label or contentDescription
 * (e.g., ["Send", "भेजें"] or ["Install", "इंस्टॉल करें"]) and clicks it.
 */
export const clickButtonByText = async (labels = []) => {
  if (!NativeAccessibility?.clickButtonByText) return false;
  if (!Array.isArray(labels) || labels.length === 0) return false;
  try {
    return Boolean(await NativeAccessibility.clickButtonByText(labels));
  } catch (err) {
    console.warn("[Accessibility] clickButtonByText error:", err?.message || String(err));
    return false;
  }
};
