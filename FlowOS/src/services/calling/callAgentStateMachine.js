/**
 * AI Calling Agent State Machine & EN/Hinglish voice command matchers.
 * States: IDLE -> INCOMING_ASKING -> ATTENDING_CALL -> OUTBOUND_DIALING -> CONVERSING -> WRAPPING_UP -> IDLE.
 * Pure JS state transitions (injectable native/conversation deps for unit testing!).
 */
import {
  answerIncomingCallNative,
  endActiveCallNative,
  findContactByNameNative,
  lookupContactNameNative,
  placeCallNative,
  setSpeakerphoneNative,
} from "./callAgentNative";
import { appendCallLog } from "./callHistoryStore";
import { createCallConversationRunner } from "./callConversationRunner";

export const DEFAULT_CALLING_PREFS = {
  enabled: false,
  inboundMode: "ask_first", // "ask_first" | "auto_when_busy" | "outbound_only"
  autoAttendAfterSec: 0, // 0 = manual only, 8 | 12
  confirmBeforeDial: true,
  introTemplate: "Hello, namaste! Main Ayan ka assistant bol raha hoon.",
  tone: "warm", // "warm" | "professional" | "casual"
  language: "hinglish", // "hinglish" | "en" | "auto"
  speakerphoneBridge: true,
  maxCallDurationSec: 120,
  vipAlwaysAsk: [],
};

const norm = (s) =>
  String(s || "").trim().toLowerCase().replace(/[.!?,।]+/g, " ").replace(/\s+/g, " ").trim();

/** Matches user voice response to an incoming call prompt. */
export const matchCallInboundReply = (transcript) => {
  const t = norm(transcript);
  if (!t) return null;
  if (/\b(tu\s+attend\s+kar|tu\s+utha\s+le|aap\s+attend|handle\s+it|you\s+answer|attend\s+kar\s+le|flow\s+attend)\b/.test(t)) {
    return "attend";
  }
  if (/\b(main\s+utha\s+raha|main\s+utha\s+loonga|chhod\s+de|i\s*ll\s+answer|i\s+will\s+take|let\s+me\s+take|decline|cut\s+kar)\b/.test(t)) {
    return "user_take";
  }
  return null;
};

/** Matches outbound AI call requests in EN + Roman Hinglish. */
export const matchCallOutboundCommand = (transcript) => {
  const raw = String(transcript || "").trim();
  const m = raw.match(/^(?:call\s+|phone\s+)?([A-Za-z][A-Za-z\s]{1,24}?)\s+(?:ko\s+call\s+(?:karke|kar\s+ke|laga\s+ke|karo\s+aur)|ko\s+call\s+karo\s+ki)\s+(.+)$/i);
  if (m) {
    return {
      contactQuery: m[1].trim(),
      goal: m[2].trim().replace(/^(?:bol\s+do|bolo|bata\s+do|poocho|pucho)\s+/i, "").trim(),
    };
  }
  const en = raw.match(/^call\s+([A-Za-z][A-Za-z\s]{1,24}?)\s+(?:and\s+(?:tell|ask|say)|to\s+(?:tell|ask|say))\s+(.+)$/i);
  if (en) return { contactQuery: en[1].trim(), goal: en[2].trim() };
  return null;
};

let state = {
  phase: "IDLE", // IDLE | INCOMING_ASKING | ATTENDING_CALL | OUTBOUND_DIALING | CONVERSING | WRAPPING_UP
  callerName: "",
  phoneNumber: "",
  direction: null,
  goal: "",
  promptText: "",
  transcript: [],
};
let activeRunner = null;
let autoAttendTimer = null;
const listeners = new Set();

const emit = (patch = {}) => {
  state = { ...state, ...patch };
  listeners.forEach((fn) => { try { fn({ ...state }); } catch { /* ignore */ } });
};

export const getCallAgentState = () => ({ ...state });
export const subscribeCallAgentState = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const clearTimers = () => {
  if (autoAttendTimer) { clearTimeout(autoAttendTimer); autoAttendTimer = null; }
};

export const resetCallAgentToIdle = () => {
  clearTimers();
  activeRunner?.stop?.();
  activeRunner = null;
  emit({ phase: "IDLE", callerName: "", phoneNumber: "", direction: null, goal: "", promptText: "", transcript: [] });
};

export const createCallAgentController = (deps = {}) => {
  const answerNative = deps.answerNative || answerIncomingCallNative;
  const endNative = deps.endNative || endActiveCallNative;
  const placeNative = deps.placeNative || placeCallNative;
  const setSpeaker = deps.setSpeaker || setSpeakerphoneNative;
  const findContact = deps.findContact || findContactByNameNative;
  const lookupName = deps.lookupName || lookupContactNameNative;
  const saveLog = deps.saveLog || appendCallLog;
  const speakToUser = deps.speakToUser || (() => Promise.resolve());
  const runRunnerFactory = deps.runRunnerFactory || createCallConversationRunner;

  const isVipAlwaysAsk = (callerName, phoneNumber, prefs) => {
    const vips = Array.isArray(prefs?.vipAlwaysAsk) ? prefs.vipAlwaysAsk : [];
    const lowName = String(callerName || "").toLowerCase();
    return vips.some((v) => {
      const sv = String(v || "").trim().toLowerCase();
      return sv && (lowName.includes(sv) || String(phoneNumber || "").includes(sv));
    });
  };

  const attendCurrentIncoming = async ({ prefs = DEFAULT_CALLING_PREFS, userName = "Ayan", speakCallFn, listenCallFn, apiPostFn } = {}) => {
    clearTimers();
    const { callerName, phoneNumber } = state;
    emit({ phase: "ATTENDING_CALL", direction: "inbound" });
    const ans = await answerNative(prefs.speakerphoneBridge !== false);
    if (!ans?.ok) {
      resetCallAgentToIdle();
      return { ok: false, reason: ans?.reason || "answer_failed" };
    }
    emit({ phase: "CONVERSING" });
    activeRunner = runRunnerFactory({
      direction: "inbound",
      callerName: callerName || "Caller",
      userName,
      prefs,
      speakFn: speakCallFn,
      listenFn: listenCallFn,
      hangupFn: endNative,
      apiPostFn,
      onTranscript: (tr) => emit({ transcript: tr }),
    });
    const res = await activeRunner.run();
    emit({ phase: "WRAPPING_UP" });
    await saveLog({ callerName: callerName || phoneNumber || "Caller", phoneNumber, direction: "inbound", durationSec: res.durationSec, summary: res.summary, transcript: res.transcript, outcome: res.outcome });
    resetCallAgentToIdle();
    return res;
  };

  const handleIncomingRinging = async ({ phoneNumber = "", contactName = "", prefs = DEFAULT_CALLING_PREFS, isBusyFocus = false, userName = "Ayan", speakCallFn, listenCallFn, apiPostFn } = {}) => {
    if (!prefs?.enabled || prefs.inboundMode === "outbound_only") return { handled: false, reason: "disabled" };
    const resolvedName = contactName || (phoneNumber ? await lookupName(phoneNumber) : "") || phoneNumber || "Unknown Caller";
    const vip = isVipAlwaysAsk(resolvedName, phoneNumber, prefs);

    if (!vip && prefs.inboundMode === "auto_when_busy" && isBusyFocus) {
      emit({ callerName: resolvedName, phoneNumber, direction: "inbound" });
      await attendCurrentIncoming({ prefs, userName, speakCallFn, listenCallFn, apiPostFn });
      return { handled: true, mode: "auto_attended", callerName: resolvedName };
    }

    const promptText = `${resolvedName} ka call aa raha hai — main attend karu ya aap uthaoge?`;
    emit({ phase: "INCOMING_ASKING", callerName: resolvedName, phoneNumber, direction: "inbound", promptText });
    await speakToUser(promptText);

    const countdownSec = Number(prefs.autoAttendAfterSec) || 0;
    if (!vip && countdownSec > 0) {
      clearTimers();
      autoAttendTimer = setTimeout(() => {
        if (getCallAgentState().phase === "INCOMING_ASKING") {
          attendCurrentIncoming({ prefs, userName, speakCallFn, listenCallFn, apiPostFn }).catch(() => {});
        }
      }, countdownSec * 1000);
    }
    return { handled: true, mode: "asking", callerName: resolvedName, promptText };
  };

  const startOutboundAgentCall = async ({ contactQuery = "", phoneNumber = "", goal = "", prefs = DEFAULT_CALLING_PREFS, userName = "Ayan", speakCallFn, listenCallFn, apiPostFn } = {}) => {
    if (!prefs?.enabled) return { ok: false, reason: "calling_agent_disabled" };
    let targetNum = String(phoneNumber || "").trim();
    let targetName = String(contactQuery || "").trim();
    if (!targetNum && targetName) {
      const matches = await findContact(targetName);
      if (!Array.isArray(matches) || matches.length === 0) return { ok: false, reason: "contact_not_found", contactQuery: targetName };
      targetNum = matches[0].number;
      targetName = matches[0].name || targetName;
    }
    if (!targetNum) return { ok: false, reason: "missing_number" };

    emit({ phase: "OUTBOUND_DIALING", callerName: targetName || targetNum, phoneNumber: targetNum, direction: "outbound", goal });
    const placed = await placeNative(targetNum, prefs.speakerphoneBridge !== false);
    if (!placed?.ok) {
      resetCallAgentToIdle();
      return { ok: false, reason: placed?.reason || "place_failed" };
    }
    emit({ phase: "CONVERSING" });
    activeRunner = runRunnerFactory({
      direction: "outbound",
      callerName: targetName || targetNum,
      userName,
      goal,
      prefs,
      speakFn: speakCallFn,
      listenFn: listenCallFn,
      hangupFn: endNative,
      apiPostFn,
      onTranscript: (tr) => emit({ transcript: tr }),
    });
    const res = await activeRunner.run();
    emit({ phase: "WRAPPING_UP" });
    await saveLog({ callerName: targetName || targetNum, phoneNumber: targetNum, direction: "outbound", durationSec: res.durationSec, summary: res.summary, transcript: res.transcript, outcome: res.outcome });
    resetCallAgentToIdle();
    return res;
  };

  const takeoverCall = async () => {
    clearTimers();
    activeRunner?.stop?.();
    activeRunner = null;
    await setSpeaker(false);
    resetCallAgentToIdle();
    return { ok: true, mode: "user_takeover" };
  };

  const endCallNow = async () => {
    clearTimers();
    activeRunner?.stop?.();
    activeRunner = null;
    await endNative();
    resetCallAgentToIdle();
    return { ok: true, mode: "ended" };
  };

  return { handleIncomingRinging, attendCurrentIncoming, startOutboundAgentCall, takeoverCall, endCallNow };
};
