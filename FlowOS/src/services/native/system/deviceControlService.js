import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const DC = Platform.OS === "android" ? requireOptionalNativeModule("FlowDeviceControl") : null;
const Alarm = Platform.OS === "android" ? requireOptionalNativeModule("FlowExactAlarm") : null;

const call = async (fn, fallback) => { try { return await fn(); } catch { return fallback; } };

export const answerCall = () => (DC?.answerCall ? call(() => DC.answerCall(), { ok: false }) : Promise.resolve({ ok: false, reason: "native_unavailable" }));
export const endCall = () => (DC?.endCall ? call(() => DC.endCall(), { ok: false }) : Promise.resolve({ ok: false, reason: "native_unavailable" }));
export const makeDirectCall = (number) => (DC?.makeDirectCall ? call(() => DC.makeDirectCall(String(number || "")), { ok: false }) : Promise.resolve({ ok: false, reason: "native_unavailable" }));
export const setSpeakerphone = (enabled) => (DC?.setSpeakerphone ? call(() => DC.setSpeakerphone(Boolean(enabled)), { ok: false }) : Promise.resolve({ ok: false }));
export const setRingerMode = (mode) => (DC?.setRingerMode ? call(() => DC.setRingerMode(String(mode || "normal")), { ok: false }) : Promise.resolve({ ok: false }));
export const setDndEnabled = (enabled) => (DC?.setDndEnabled ? call(() => DC.setDndEnabled(Boolean(enabled)), { ok: false }) : Promise.resolve({ ok: false }));
export const openAutoStartSettings = () => (DC?.openAutoStartSettings ? call(() => DC.openAutoStartSettings(), false) : Promise.resolve(false));
export const openAppDetails = () => (DC?.openAppDetails ? call(() => DC.openAppDetails(), false) : Promise.resolve(false));
export const openSpecialPermissionSettings = (type) => (DC?.openSpecialPermissionSettings ? call(() => DC.openSpecialPermissionSettings(String(type || "")), false) : Promise.resolve(false));
export const hasAllFilesAccess = () => (DC?.hasAllFilesAccess ? call(() => DC.hasAllFilesAccess(), false) : Promise.resolve(false));
export const canRequestPackageInstalls = () => (DC?.canRequestPackageInstalls ? call(() => DC.canRequestPackageInstalls(), false) : Promise.resolve(false));

export const scheduleExactTrigger = (id, epochMs, payload = {}) =>
  Alarm?.scheduleExactTrigger
    ? call(() => Alarm.scheduleExactTrigger(String(id), Number(epochMs), JSON.stringify(payload || {})), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const cancelTrigger = (id) =>
  Alarm?.cancelTrigger ? call(() => Alarm.cancelTrigger(String(id)), { ok: false }) : Promise.resolve({ ok: false });

export const listTriggers = async () =>
  Alarm?.listTriggers ? call(async () => JSON.parse((await Alarm.listTriggers()) || "[]"), []) : [];
