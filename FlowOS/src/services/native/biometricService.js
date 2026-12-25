import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const BiometricNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowBiometric") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[Biometric] error:", err?.message || String(err));
    return fallback;
  }
};

export const canAuthenticate = () =>
  BiometricNative?.canAuthenticate
    ? safeCall(() => BiometricNative.canAuthenticate(), { ok: false, available: false, status: "error" })
    : Promise.resolve({ ok: false, available: false, status: "native_unavailable" });

export const authenticate = ({ title = "Confirm Action", subtitle = "" } = {}) =>
  BiometricNative?.authenticate
    ? safeCall(() => BiometricNative.authenticate(String(title), subtitle ? String(subtitle) : null), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
