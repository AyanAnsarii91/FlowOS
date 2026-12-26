import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeNotifications =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowNotifications")
    : null;

/** Checks whether FlowOS has Android Notification Listener access enabled. */
export const isNotificationAccessEnabled = async () => {
  if (!NativeNotifications?.isNotificationAccessEnabled) return false;
  try {
    return Boolean(await NativeNotifications.isNotificationAccessEnabled());
  } catch (err) {
    console.warn("[Notifications] isNotificationAccessEnabled error:", err?.message || String(err));
    return false;
  }
};

/** Opens Android Notification Access settings so the user can grant permission. */
export const openNotificationAccessSettings = async () => {
  try {
    if (NativeNotifications?.openNotificationAccessSettings) {
      return Boolean(await NativeNotifications.openNotificationAccessSettings());
    }
    if (Platform.OS === "android") await Linking.openSettings();
    return true;
  } catch (err) {
    console.warn("[Notifications] openNotificationAccessSettings error:", err?.message || String(err));
    return false;
  }
};

/**
 * Returns recent non-ongoing notifications captured in memory (last 30).
 * Optionally filtered by packageName substring and limit.
 */
export const getRecentNotifications = async ({ packageName = null, limit = 20 } = {}) => {
  if (!NativeNotifications?.getRecentNotifications) return [];
  try {
    const raw = await NativeNotifications.getRecentNotifications(
      packageName ? String(packageName) : null,
      Number(limit) || 20
    );
    return raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.warn("[Notifications] getRecentNotifications error:", err?.message || String(err));
    return [];
  }
};

/** Clears the bounded in-memory notification ring buffer. */
export const clearRecentNotifications = async () => {
  if (!NativeNotifications?.clearRecentNotifications) return;
  try {
    await NativeNotifications.clearRecentNotifications();
  } catch (err) {
    console.warn("[Notifications] clearRecentNotifications error:", err?.message || String(err));
  }
};

/**
 * Subscribes to live incoming notifications ({ packageName, appLabel, title, text, timestamp }).
 * Returns an unsubscribe function (safe no-op on older builds / Expo Go).
 */
export const addNotificationListener = (callback) => {
  if (!NativeNotifications?.addListener || typeof callback !== "function") {
    return () => {};
  }
  try {
    const sub = NativeNotifications.addListener("onNotificationReceived", callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};
