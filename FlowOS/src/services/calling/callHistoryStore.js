import AsyncStorage from "@react-native-async-storage/async-storage";

const CALL_HISTORY_KEY = "flowos-ai-call-history-v1";
const MAX_CALL_LOGS = 50;

let memLogs = null;

export const loadCallHistory = async () => {
  if (Array.isArray(memLogs)) return memLogs;
  try {
    const raw = await AsyncStorage.getItem(CALL_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    memLogs = Array.isArray(parsed) ? parsed.slice(0, MAX_CALL_LOGS) : [];
  } catch {
    memLogs = [];
  }
  return memLogs;
};

export const appendCallLog = async (entry = {}) => {
  const list = await loadCallHistory();
  const nextItem = {
    id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    callerName: String(entry.callerName || "Unknown Caller").trim(),
    phoneNumber: String(entry.phoneNumber || "").trim(),
    direction: entry.direction === "outbound" ? "outbound" : "inbound",
    durationSec: Math.max(0, Math.round(Number(entry.durationSec) || 0)),
    summary: String(entry.summary || "Call completed.").trim().slice(0, 300),
    transcript: Array.isArray(entry.transcript) ? entry.transcript.slice(-24) : [],
    outcome: String(entry.outcome || "handled").trim(),
    timestamp: Number(entry.timestamp) || Date.now(),
  };
  memLogs = [nextItem, ...list].slice(0, MAX_CALL_LOGS);
  try {
    await AsyncStorage.setItem(CALL_HISTORY_KEY, JSON.stringify(memLogs));
  } catch { /* non-fatal */ }
  return nextItem;
};

export const clearCallHistory = async () => {
  memLogs = [];
  try {
    await AsyncStorage.removeItem(CALL_HISTORY_KEY);
  } catch { /* non-fatal */ }
};
