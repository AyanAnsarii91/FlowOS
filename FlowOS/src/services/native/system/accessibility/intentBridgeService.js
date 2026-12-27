import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const IB = Platform.OS === "android" ? requireOptionalNativeModule("FlowIntentBridge") : null;
const call = async (fn, fallback) => { try { return await fn(); } catch { return fallback; } };

export const launchGenericIntent = (opts = {}) =>
  IB?.launchIntent
    ? call(() => IB.launchIntent({ ...opts, extrasJson: opts.extras ? JSON.stringify(opts.extras) : opts.extrasJson }), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const sendGenericBroadcast = (opts = {}) =>
  IB?.sendBroadcast
    ? call(() => IB.sendBroadcast({ ...opts, extrasJson: opts.extras ? JSON.stringify(opts.extras) : opts.extrasJson }), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const queryIntentActivities = (action, dataUri = null) =>
  IB?.queryIntentActivities
    ? call(() => IB.queryIntentActivities(String(action || ""), dataUri), { ok: false, activities: [] })
    : Promise.resolve({ ok: false, activities: [] });

export const checkPermissionStatus = (name) =>
  IB?.checkPermissionStatus
    ? call(() => IB.checkPermissionStatus(String(name || "")), { ok: false, granted: false })
    : Promise.resolve({ ok: false, granted: false });

export const openPermissionScreen = (name) =>
  IB?.openPermissionScreen
    ? call(() => IB.openPermissionScreen(String(name || "")), false)
    : Promise.resolve(false);
