import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const UsageStatsNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowUsageStats") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[UsageStats] error:", err?.message || String(err));
    return fallback;
  }
};

export const hasUsageAccess = () =>
  UsageStatsNative?.hasUsageAccess
    ? safeCall(() => UsageStatsNative.hasUsageAccess(), { ok: false, granted: false })
    : Promise.resolve({ ok: false, granted: false, reason: "native_unavailable" });

export const openUsageAccessSettings = () =>
  UsageStatsNative?.openUsageAccessSettings
    ? safeCall(() => UsageStatsNative.openUsageAccessSettings(), false)
    : Promise.resolve(false);

export const getUsageSummary = (hoursBack = 24) =>
  UsageStatsNative?.getUsageSummary
    ? safeCall(() => UsageStatsNative.getUsageSummary(Number(hoursBack) || 24), { ok: false, totalMinutes: 0, apps: [] })
    : Promise.resolve({ ok: false, totalMinutes: 0, apps: [], reason: "native_unavailable" });

export const hasUsagePermission = () =>
  UsageStatsNative?.hasUsagePermission
    ? safeCall(() => UsageStatsNative.hasUsagePermission(), false)
    : Promise.resolve(false);

export const getForegroundAppFallback = () =>
  UsageStatsNative?.getForegroundAppFallback
    ? safeCall(() => UsageStatsNative.getForegroundAppFallback(), { ok: false, packageName: "" })
    : Promise.resolve({ ok: false, packageName: "", reason: "native_unavailable" });

export const getTodayUsageSummary = () =>
  UsageStatsNative?.getTodayUsageSummary
    ? safeCall(() => UsageStatsNative.getTodayUsageSummary(), { ok: false, totalMinutes: 0, apps: [] })
    : Promise.resolve({ ok: false, totalMinutes: 0, apps: [], reason: "native_unavailable" });

export const getRecentApps = (limit = 10) =>
  UsageStatsNative?.getRecentApps
    ? safeCall(() => UsageStatsNative.getRecentApps(Number(limit) || 10), { ok: false, apps: [] })
    : Promise.resolve({ ok: false, apps: [], reason: "native_unavailable" });

export const getRecentLaunchEvents = (hours = 24, limit = 100) =>
  UsageStatsNative?.getRecentLaunchEvents
    ? safeCall(() => UsageStatsNative.getRecentLaunchEvents(Number(hours) || 24, Number(limit) || 100), { ok: false, events: [] })
    : Promise.resolve({ ok: false, events: [], reason: "native_unavailable" });
