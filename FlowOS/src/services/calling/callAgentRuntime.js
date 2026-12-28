/**
 * Store-free global runtime wiring for FlowCallAgentModule:
 * - Starts/stops OS Call State monitor when enabled in Calling Settings
 * - Handles RINGING ask-first prompt + "Let FlowOS Attend" / "I'll Answer" actions
 * - Executes CALL_AGENT_OUTBOUND intents using apiClient /api/assistant/call-turn
 */
import client from "../ai/apiClient";
import { speakLocalOffline } from "../offline/voice/localTtsService";
import { isOfflineOnlySync } from "../offline/core/offlineModeStore";
import {
  addCallStateListener,
  startCallStateMonitor,
  stopCallStateMonitor,
} from "./callAgentNative";
import {
  DEFAULT_CALLING_PREFS,
  createCallAgentController,
  getCallAgentState,
  matchCallInboundReply,
} from "./callAgentStateMachine";

let runtimeCfg = { getPrefs: () => DEFAULT_CALLING_PREFS, getUserName: () => "Ayan", getBusy: () => false, onSpeakPrompt: null };
let monitorUnsub = null;
let monitorRunning = false;

const apiPostFn = async (url, payload, opts) => {
  if (isOfflineOnlySync()) throw new Error("offline_mode");
  return client.post(url, payload, opts);
};

const speakCallTurnLine = async (text) => {
  if (!text) return;
  if (typeof runtimeCfg.onSpeakPrompt === "function") {
    await runtimeCfg.onSpeakPrompt(text);
    return;
  }
  await speakLocalOffline(text, { emotion: "happy" }).catch(() => {});
};

const controller = createCallAgentController({
  speakToUser: speakCallTurnLine,
});

export const configureCallAgentRuntime = ({ getPrefs, getUserName, getBusy, onSpeakPrompt } = {}) => {
  runtimeCfg = {
    getPrefs: getPrefs || runtimeCfg.getPrefs,
    getUserName: getUserName || runtimeCfg.getUserName,
    getBusy: getBusy || runtimeCfg.getBusy,
    onSpeakPrompt: onSpeakPrompt || runtimeCfg.onSpeakPrompt,
  };
};

export const syncCallMonitorWithEnabled = async (enabled) => {
  const on = Boolean(enabled);
  if (on && !monitorRunning) {
    const ok = await startCallStateMonitor();
    monitorRunning = Boolean(ok);
    if (!monitorUnsub) {
      monitorUnsub = addCallStateListener((ev) => {
        const stateStr = String(ev?.state || "").toUpperCase();
        if (stateStr === "RINGING") {
          const prefs = runtimeCfg.getPrefs?.() || DEFAULT_CALLING_PREFS;
          controller.handleIncomingRinging({
            phoneNumber: String(ev?.incomingNumber || ev?.phoneNumber || ""),
            contactName: String(ev?.contactName || ""),
            prefs,
            isBusyFocus: Boolean(runtimeCfg.getBusy?.()),
            userName: runtimeCfg.getUserName?.() || "Ayan",
            speakCallFn: speakCallTurnLine,
            apiPostFn,
          }).catch(() => {});
        } else if (stateStr === "IDLE" && getCallAgentState().phase !== "IDLE") {
          controller.takeoverCall().catch(() => {});
        }
      });
    }
    return ok;
  }
  if (!on && monitorRunning) {
    monitorRunning = false;
    try { monitorUnsub?.(); } catch { /* ignore */ }
    monitorUnsub = null;
    await stopCallStateMonitor().catch(() => {});
  }
  return false;
};

export const attendIncomingFromBanner = () =>
  controller.attendCurrentIncoming({
    prefs: runtimeCfg.getPrefs?.() || DEFAULT_CALLING_PREFS,
    userName: runtimeCfg.getUserName?.() || "Ayan",
    speakCallFn: speakCallTurnLine,
    apiPostFn,
  });

export const takeoverOrDismissCallBanner = () => controller.takeoverCall();
export const endAgentCallFromBanner = () => controller.endCallNow();

export const tryInboundCallVoiceReply = (transcript) => {
  if (getCallAgentState().phase !== "INCOMING_ASKING") return false;
  const match = matchCallInboundReply(transcript);
  if (match === "attend") {
    attendIncomingFromBanner().catch(() => {});
    return true;
  }
  if (match === "user_take") {
    takeoverOrDismissCallBanner().catch(() => {});
    return true;
  }
  return false;
};

export const executeOutboundCallAgent = async (params = {}, options = {}) => {
  const prefs = options?.callingPrefs || runtimeCfg.getPrefs?.() || DEFAULT_CALLING_PREFS;
  if (!prefs?.enabled) {
    return { ok: false, narrate: true, message: "AI Calling Agent Settings mein off hai — pehle enable karein." };
  }
  return controller.startOutboundAgentCall({
    contactQuery: String(params.contactQuery || params.contactName || "").trim(),
    phoneNumber: String(params.phoneNumber || "").trim(),
    goal: String(params.goal || "").trim(),
    prefs,
    userName: options?.userName || runtimeCfg.getUserName?.() || "Ayan",
    speakCallFn: options?.callbacks?.onNarrate || speakCallTurnLine,
    apiPostFn,
  });
};
