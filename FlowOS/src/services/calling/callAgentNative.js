import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeCallAgent =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowCallAgent") : null;

const safe = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[CallAgentNative] error:", err?.message || String(err));
    return fallback;
  }
};

export const isCallAgentNativeAvailable = () => Boolean(NativeCallAgent?.placeCall);

export const getCallPermissionsStatus = () =>
  NativeCallAgent?.getCallPermissionsStatus
    ? safe(() => NativeCallAgent.getCallPermissionsStatus(), { callPhone: false, answerCalls: false, phoneState: false, contacts: false })
    : Promise.resolve({ callPhone: false, answerCalls: false, phoneState: false, contacts: false, reason: "native_unavailable" });

export const placeCallNative = (phoneNumber, enableSpeaker = true) =>
  NativeCallAgent?.placeCall
    ? safe(() => NativeCallAgent.placeCall(String(phoneNumber || ""), Boolean(enableSpeaker)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const answerIncomingCallNative = (enableSpeaker = true) =>
  NativeCallAgent?.answerIncomingCall
    ? safe(() => NativeCallAgent.answerIncomingCall(Boolean(enableSpeaker)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const endActiveCallNative = () =>
  NativeCallAgent?.endActiveCall
    ? safe(() => NativeCallAgent.endActiveCall(), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const setSpeakerphoneNative = (enabled) =>
  NativeCallAgent?.setSpeakerphone
    ? safe(() => NativeCallAgent.setSpeakerphone(Boolean(enabled)), false)
    : Promise.resolve(false);

export const lookupContactNameNative = (phoneNumber) =>
  NativeCallAgent?.lookupContactName
    ? safe(() => NativeCallAgent.lookupContactName(String(phoneNumber || "")), "")
    : Promise.resolve("");

export const findContactByNameNative = (query) =>
  NativeCallAgent?.findContactByName
    ? safe(() => NativeCallAgent.findContactByName(String(query || "")), [])
    : Promise.resolve([]);

export const startCallStateMonitor = () =>
  NativeCallAgent?.startCallStateMonitor
    ? safe(() => NativeCallAgent.startCallStateMonitor(), false)
    : Promise.resolve(false);

export const stopCallStateMonitor = () =>
  NativeCallAgent?.stopCallStateMonitor
    ? safe(() => NativeCallAgent.stopCallStateMonitor(), false)
    : Promise.resolve(false);

export const addCallStateListener = (cb) => {
  if (!NativeCallAgent?.addListener || typeof cb !== "function") return () => {};
  try {
    const sub = NativeCallAgent.addListener("onCallStateChanged", cb);
    return () => { try { sub?.remove?.(); } catch { /* safe ignore */ } };
  } catch {
    return () => {};
  }
};
