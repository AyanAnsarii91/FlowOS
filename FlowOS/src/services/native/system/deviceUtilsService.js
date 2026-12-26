import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeDeviceUtils =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowDeviceUtils")
    : null;

/** Gets current stream volume percentage (0..100). Streams: music|ring|alarm|notification|call. */
export const getVolume = async (stream = "music") => {
  if (!NativeDeviceUtils?.getVolume) return { ok: false, percent: 0, reason: "native_unavailable" };
  try {
    return await NativeDeviceUtils.getVolume(String(stream || "music"));
  } catch (err) {
    console.warn("[DeviceUtils] getVolume error:", err?.message || String(err));
    return { ok: false, percent: 0, reason: err?.message || "error" };
  }
};

/** Sets stream volume percentage (0..100). Streams: music|ring|alarm|notification|call. */
export const setVolume = async (percent, stream = "music") => {
  if (!NativeDeviceUtils?.setVolume) return { ok: false, reason: "native_unavailable" };
  try {
    const safePct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    return await NativeDeviceUtils.setVolume(safePct, String(stream || "music"));
  } catch (err) {
    console.warn("[DeviceUtils] setVolume error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "error" };
  }
};

/** Gets current screen brightness percentage (0..100). */
export const getBrightness = async () => {
  if (!NativeDeviceUtils?.getBrightness) return { ok: false, percent: 0, reason: "native_unavailable" };
  try {
    return await NativeDeviceUtils.getBrightness();
  } catch (err) {
    console.warn("[DeviceUtils] getBrightness error:", err?.message || String(err));
    return { ok: false, percent: 0, reason: err?.message || "error" };
  }
};

/**
 * Sets screen brightness percentage (0..100).
 * Returns { ok: false, needsPermission: "WRITE_SETTINGS" } if permission isn't granted.
 */
export const setBrightness = async (percent) => {
  if (!NativeDeviceUtils?.setBrightness) return { ok: false, reason: "native_unavailable" };
  try {
    const safePct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    return await NativeDeviceUtils.setBrightness(safePct);
  } catch (err) {
    console.warn("[DeviceUtils] setBrightness error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "error" };
  }
};

/** Opens Android's "Modify system settings" page so the user can grant WRITE_SETTINGS. */
export const openWriteSettings = async () => {
  try {
    if (NativeDeviceUtils?.openWriteSettings) {
      return Boolean(await NativeDeviceUtils.openWriteSettings());
    }
    if (Platform.OS === "android") await Linking.openSettings();
    return true;
  } catch (err) {
    console.warn("[DeviceUtils] openWriteSettings error:", err?.message || String(err));
    return false;
  }
};

/** Reads battery level, charging state, and charging type ("ac"|"usb"|"wireless"|"none"). */
export const getBatteryInfo = async () => {
  if (!NativeDeviceUtils?.getBatteryInfo) {
    return { ok: false, level: -1, isCharging: false, chargingType: "none", reason: "native_unavailable" };
  }
  try {
    return await NativeDeviceUtils.getBatteryInfo();
  } catch (err) {
    console.warn("[DeviceUtils] getBatteryInfo error:", err?.message || String(err));
    return { ok: false, level: -1, isCharging: false, chargingType: "none", reason: err?.message || "error" };
  }
};
