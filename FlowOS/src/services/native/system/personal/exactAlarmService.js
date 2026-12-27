import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const ExactAlarmNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowExactAlarm") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[ExactAlarm] error:", err?.message || String(err));
    return fallback;
  }
};

export const scheduleExactAlarm = ({ id, triggerAtMs, title = "FlowOS Alarm", message = "" } = {}) =>
  ExactAlarmNative?.scheduleExactAlarm
    ? safeCall(
        () => ExactAlarmNative.scheduleExactAlarm(Number(id), Number(triggerAtMs), String(title), String(message)),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const cancelExactAlarm = (id) =>
  ExactAlarmNative?.cancelExactAlarm
    ? safeCall(() => ExactAlarmNative.cancelExactAlarm(Number(id)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const openExactAlarmSettings = () =>
  ExactAlarmNative?.openExactAlarmSettings
    ? safeCall(() => ExactAlarmNative.openExactAlarmSettings(), false)
    : Promise.resolve(false);

export const scheduleExactTrigger = ({ id, epochMs, payload = {} } = {}) =>
  ExactAlarmNative?.scheduleExactTrigger
    ? safeCall(
        () =>
          ExactAlarmNative.scheduleExactTrigger(
            String(id),
            Number(epochMs),
            typeof payload === "string" ? payload : JSON.stringify(payload || {})
          ),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const cancelTrigger = (id) =>
  ExactAlarmNative?.cancelTrigger
    ? safeCall(() => ExactAlarmNative.cancelTrigger(String(id)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const listTriggers = async () => {
  if (!ExactAlarmNative?.listTriggers) return [];
  const raw = await safeCall(() => ExactAlarmNative.listTriggers(), "[]");
  try {
    return typeof raw === "string" ? JSON.parse(raw) : Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
};
