import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const LocationNavNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowLocationNav") : null;

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[LocationService] native call error:", err?.message || String(err));
    return fallback;
  }
};

/** Returns last known GPS coordinates { ok, lat, lng, accuracy } or needsPermission: "LOCATION". */
export const getCurrentLocation = () =>
  LocationNavNative?.getCurrentLocation
    ? safeCall(() => LocationNavNative.getCurrentLocation(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Opens Google Maps search or navigation (mode: "navigate"|"drive"|"walk"), with browser fallback. */
export const openMaps = async (query = "", { mode = null } = {}) => {
  const clean = String(query || "").trim();
  if (!clean) return { ok: false, reason: "empty_query" };
  if (LocationNavNative?.openMaps) {
    return safeCall(() => LocationNavNative.openMaps(clean, mode ? String(mode) : null), { ok: false, reason: "error" });
  }
  try {
    await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`);
    return { ok: true, query: clean, app: "browser" };
  } catch (err) {
    return { ok: false, reason: err?.message || "maps_failed" };
  }
};
