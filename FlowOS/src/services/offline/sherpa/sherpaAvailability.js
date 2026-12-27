import { Platform, TurboModuleRegistry } from "react-native";

let cachedStatus = null;
let warnedOnce = false;

/**
 * Non-throwing native TurboModule probe for react-native-sherpa-onnx + peer deps.
 * Prevents TurboModuleRegistry.getEnforcing('ReactNativeFs' | 'SherpaOnnx') crashes
 * on older pre-sherpa dev build APKs. Caches result and logs at most one WARN.
 */
export const getSherpaNativeStatus = () => {
  if (cachedStatus) return cachedStatus;

  if (Platform.OS !== "android") {
    cachedStatus = { available: false, hasSherpa: false, hasFs: false, missing: ["android_only"] };
    return cachedStatus;
  }

  let hasSherpa = false;
  let hasFs = false;
  try { hasSherpa = TurboModuleRegistry.get("SherpaOnnx") != null; } catch { hasSherpa = false; }
  try { hasFs = TurboModuleRegistry.get("ReactNativeFs") != null; } catch { hasFs = false; }

  const missing = [];
  if (!hasSherpa) missing.push("SherpaOnnx");
  if (!hasFs) missing.push("ReactNativeFs");

  const available = hasSherpa && hasFs;
  if (!available && !warnedOnce) {
    warnedOnce = true;
    console.warn(`[sherpa] Requires updated dev build (sherpa-onnx) — missing: ${missing.join(", ")}`);
  }

  cachedStatus = { available, hasSherpa, hasFs, missing };
  return cachedStatus;
};

export const isSherpaNativeAvailable = () => getSherpaNativeStatus().available;
