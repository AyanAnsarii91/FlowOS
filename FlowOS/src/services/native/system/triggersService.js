import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const getModule = (name) =>
  Platform.OS === "android" ? requireOptionalNativeModule(name) : null;

const TriggersNative = getModule("FlowTriggers");
const SchedulerNative = getModule("FlowScheduler");

const safeListen = (eventName, callback) => {
  if (!TriggersNative?.addListener || typeof callback !== "function") {
    return () => {};
  }
  try {
    const sub = TriggersNative.addListener(eventName, callback);
    return () => {
      try { sub?.remove?.(); } catch { /* safe ignore */ }
    };
  } catch {
    return () => {};
  }
};

/** Subscribes to power_connected / power_disconnected / battery_low events. */
export const addPowerEventListener = (callback) => safeListen("onPowerEvent", callback);

/** Subscribes to wired_headset / bluetooth_acl connect/disconnect events. */
export const addHeadsetEventListener = (callback) => safeListen("onHeadsetEvent", callback);

/** Schedules a Doze-safe background reminder notification via AlarmManager. */
export const scheduleReminder = async ({ id, triggerAtMs, title = "FlowOS Reminder", body = "" } = {}) => {
  if (!SchedulerNative?.scheduleReminder) {
    return { ok: false, reason: "native_unavailable" };
  }
  try {
    return await SchedulerNative.scheduleReminder(
      Number(id),
      Number(triggerAtMs),
      String(title),
      String(body)
    );
  } catch (err) {
    console.warn("[Triggers] scheduleReminder error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "error" };
  }
};

/** Cancels a scheduled reminder notification cleanly. */
export const cancelReminder = async (id) => {
  if (!SchedulerNative?.cancelReminder) {
    return { ok: false, reason: "native_unavailable" };
  }
  try {
    return await SchedulerNative.cancelReminder(Number(id));
  } catch (err) {
    console.warn("[Triggers] cancelReminder error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "error" };
  }
};
