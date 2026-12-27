import { Linking, Platform, Share } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const getModule = (name) =>
  Platform.OS === "android" ? requireOptionalNativeModule(name) : null;

const AppManagerNative = getModule("FlowAppManager");
const ConnectivityNative = getModule("FlowConnectivity");
const LocationNative = getModule("FlowLocation");
const ShareNative = getModule("FlowShare");

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[DeviceExtra] native call error:", err?.message || String(err));
    return fallback;
  }
};

// --- App & Storage Manager ---
export const getInstalledApps = ({ includeSystem = false } = {}) =>
  AppManagerNative?.getInstalledApps
    ? safeCall(() => AppManagerNative.getInstalledApps(Boolean(includeSystem)), { ok: false, apps: [], reason: "error" })
    : Promise.resolve({ ok: false, apps: [], reason: "native_unavailable" });

export const getInstalledLaunchableApps = () =>
  AppManagerNative?.getInstalledLaunchableApps
    ? safeCall(() => AppManagerNative.getInstalledLaunchableApps(), { ok: false, apps: [], reason: "error" })
    : Promise.resolve({ ok: false, apps: [], reason: "native_unavailable" });

export const launchAppByPackageOrName = (query = "") =>
  query && AppManagerNative?.launchAppByPackageOrName
    ? safeCall(() => AppManagerNative.launchAppByPackageOrName(String(query)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const openAppInfo = (packageName = "") =>
  packageName && AppManagerNative?.openAppInfo
    ? safeCall(() => AppManagerNative.openAppInfo(String(packageName)), false)
    : Promise.resolve(false);

export const getStorageInfo = () =>
  AppManagerNative?.getStorageInfo
    ? safeCall(() => AppManagerNative.getStorageInfo(), { ok: false, totalBytes: 0, freeBytes: 0, usedBytes: 0, reason: "error" })
    : Promise.resolve({ ok: false, totalBytes: 0, freeBytes: 0, usedBytes: 0, reason: "native_unavailable" });

// --- Connectivity / Ringer / DND / Auto-Rotate ---
export const getRingerMode = () =>
  ConnectivityNative?.getRingerMode
    ? safeCall(() => ConnectivityNative.getRingerMode(), { ok: false, mode: "unknown", reason: "error" })
    : Promise.resolve({ ok: false, mode: "unknown", reason: "native_unavailable" });

export const setRingerMode = (mode = "normal") =>
  ConnectivityNative?.setRingerMode
    ? safeCall(() => ConnectivityNative.setRingerMode(String(mode)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const setDndMode = (enabled = false) =>
  ConnectivityNative?.setDndMode
    ? safeCall(() => ConnectivityNative.setDndMode(Boolean(enabled)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const openDndSettings = () =>
  ConnectivityNative?.openDndSettings
    ? safeCall(() => ConnectivityNative.openDndSettings(), false)
    : Platform.OS === "android"
      ? Linking.openSettings().then(() => true).catch(() => false)
      : Promise.resolve(false);

export const setAutoRotate = (enabled = false) =>
  ConnectivityNative?.setAutoRotate
    ? safeCall(() => ConnectivityNative.setAutoRotate(Boolean(enabled)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const openSettingsPanel = (panel = "internet") =>
  ConnectivityNative?.openSettingsPanel
    ? safeCall(() => ConnectivityNative.openSettingsPanel(String(panel)), false)
    : Platform.OS === "android"
      ? Linking.openSettings().then(() => true).catch(() => false)
      : Promise.resolve(false);

// --- One-Shot Location ---
export const getLastKnownLocation = () =>
  LocationNative?.getLastKnownLocation
    ? safeCall(() => LocationNative.getLastKnownLocation(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Universal Share ---
export const shareText = async (text = "", title = "Share via") => {
  if (ShareNative?.shareText) {
    return safeCall(() => ShareNative.shareText(String(text), String(title)), { ok: false, reason: "error" });
  }
  try {
    await Share.share({ message: String(text), title: String(title) });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err?.message || "share_failed" };
  }
};
