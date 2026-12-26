import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const ShortcutsNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowShortcuts") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[Shortcuts] error:", err?.message || String(err));
    return fallback;
  }
};

export const setupDefaultShortcuts = () =>
  ShortcutsNative?.setupDefaultShortcuts
    ? safeCall(() => ShortcutsNative.setupDefaultShortcuts(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const clearShortcuts = () =>
  ShortcutsNative?.clearShortcuts
    ? safeCall(() => ShortcutsNative.clearShortcuts(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
