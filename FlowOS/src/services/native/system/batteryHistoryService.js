import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const BatteryHistoryNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowBatteryHistory") : null;

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[BatteryHistory] error:", err?.message || String(err));
    return fallback;
  }
};

/** Returns recent charging sessions plus today's summary stats. */
export const getChargingHistory = (limit = 20) =>
  BatteryHistoryNative?.getChargingHistory
    ? safeCall(
        () => BatteryHistoryNative.getChargingHistory(Number(limit) || 20),
        { ok: false, sessions: [], todaySessions: 0, avgPctPerMin: 0, totalMinutesToday: 0 }
      )
    : Promise.resolve({ ok: false, sessions: [], todaySessions: 0, avgPctPerMin: 0, totalMinutesToday: 0, reason: "native_unavailable" });

/** Returns live battery percent, charging state, pluggedType, tempC, and health. */
export const getCurrentBatteryInfo = () =>
  BatteryHistoryNative?.getCurrentBatteryInfo
    ? safeCall(
        () => BatteryHistoryNative.getCurrentBatteryInfo(),
        { ok: false, percent: -1, isCharging: false, pluggedType: "none", tempC: 0, health: "unknown" }
      )
    : Promise.resolve({ ok: false, percent: -1, isCharging: false, pluggedType: "none", tempC: 0, health: "unknown", reason: "native_unavailable" });

/** Clears all locally logged charging sessions. */
export const clearChargingHistory = () =>
  BatteryHistoryNative?.clearChargingHistory
    ? safeCall(() => BatteryHistoryNative.clearChargingHistory(), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
