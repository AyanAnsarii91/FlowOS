import AsyncStorage from "@react-native-async-storage/async-storage";

const SETTINGS_KEY = "@flowos/palmshare/settings_v1";
const HISTORY_KEY = "@flowos/palmshare/history_v1";
const MAX_HISTORY = 20;

export const DEFAULT_SENSITIVE_EXTENSIONS = [
  ".pdf", ".apk", ".zip", ".doc", ".docx",
  ".xls", ".xlsx", ".json", ".env", ".key", ".pem",
];

export const DEFAULT_SETTINGS = {
  enabled: true,
  deviceName: "FlowOS Device",
  biometricMode: "sensitive_only", // "sensitive_only" | "always" | "off"
  autoGrabMode: "smart", // "smart" | "screenshot_only" | "ask"
  saveSubfolder: "PalmShare",
  keepScreenAwake: true,
  autoAcceptKnownPeers: false,
  gestureMode: false,
  onboardingDismissed: false,
  knownPeers: [], // [{ name, lastConnectedAt }]
  sensitiveExtensions: DEFAULT_SENSITIVE_EXTENSIONS,
};

let state = {
  hydrated: false,
  settings: { ...DEFAULT_SETTINGS },
  history: [],
};

let hydratePromise = null;
const listeners = new Set();

const notify = () => {
  const snapshot = getPalmShareStoreSnapshot();
  listeners.forEach((cb) => {
    try { cb(snapshot); } catch { /* safe ignore */ }
  });
};

export const formatPalmShareBytes = (rawBytes = 0) => {
  const bytes = Number(rawBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  const TB = GB * 1024;
  if (bytes >= TB) return `${(bytes / TB).toFixed(2)} TB`;
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(bytes >= 100 * MB ? 0 : 1)} MB`;
  if (bytes >= KB) return `${(bytes / KB).toFixed(bytes >= 100 * KB ? 0 : 1)} KB`;
  return `${Math.round(bytes)} B`;
};

export const getFileExtension = (fileName = "") => {
  const clean = String(fileName || "").trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot) : "";
};

export const isSensitiveFile = (fileName = "", extensions = DEFAULT_SENSITIVE_EXTENSIONS) => {
  const ext = getFileExtension(fileName);
  if (!ext) return false;
  const list = Array.isArray(extensions) ? extensions : DEFAULT_SENSITIVE_EXTENSIONS;
  return list.some((e) => String(e || "").trim().toLowerCase() === ext);
};

export const getPalmShareStoreSnapshot = () => ({
  hydrated: state.hydrated,
  settings: {
    ...state.settings,
    knownPeers: [...(state.settings.knownPeers || [])],
    sensitiveExtensions: [...(state.settings.sensitiveExtensions || DEFAULT_SENSITIVE_EXTENSIONS)],
  },
  history: [...state.history],
});

export const subscribePalmShareStore = (callback) => {
  if (typeof callback !== "function") return () => {};
  listeners.add(callback);
  return () => listeners.delete(callback);
};

export const hydratePalmShareStore = async () => {
  if (state.hydrated) return getPalmShareStoreSnapshot();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const [rawSettings, rawHistory] = await Promise.all([
        AsyncStorage.getItem(SETTINGS_KEY),
        AsyncStorage.getItem(HISTORY_KEY),
      ]);
      const parsedSettings = rawSettings ? JSON.parse(rawSettings) : {};
      const parsedHistory = rawHistory ? JSON.parse(rawHistory) : [];
      state = {
        hydrated: true,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(parsedSettings && typeof parsedSettings === "object" ? parsedSettings : {}),
        },
        history: Array.isArray(parsedHistory) ? parsedHistory.slice(0, MAX_HISTORY) : [],
      };
    } catch {
      state = { ...state, hydrated: true };
    }
    notify();
    return getPalmShareStoreSnapshot();
  })();
  try {
    return await hydratePromise;
  } finally {
    hydratePromise = null;
  }
};

export const updatePalmShareSettings = async (patch = {}) => {
  const nextSettings = {
    ...state.settings,
    ...patch,
    deviceName: String(patch.deviceName ?? state.settings.deviceName ?? "FlowOS Device").trim() || "FlowOS Device",
    saveSubfolder: String(patch.saveSubfolder ?? state.settings.saveSubfolder ?? "PalmShare")
      .replace(/[^a-zA-Z0-9._ -]/g, "_")
      .trim() || "PalmShare",
  };
  state = { ...state, settings: nextSettings };
  notify();
  try {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(nextSettings));
  } catch { /* non-fatal */ }
  return getPalmShareStoreSnapshot();
};

export const getOnboardingDismissed = () => Boolean(state.settings.onboardingDismissed);

export const setOnboardingDismissed = async (dismissed = true) =>
  updatePalmShareSettings({ onboardingDismissed: Boolean(dismissed) });

export const rememberKnownPeer = async (peerName = "") => {
  const clean = String(peerName || "").trim();
  if (!clean) return;
  const prev = Array.isArray(state.settings.knownPeers) ? state.settings.knownPeers : [];
  const filtered = prev.filter((p) => String(p?.name || "").toLowerCase() !== clean.toLowerCase());
  const nextPeers = [{ name: clean, lastConnectedAt: Date.now() }, ...filtered].slice(0, 12);
  await updatePalmShareSettings({ knownPeers: nextPeers });
};

export const isKnownPeerName = (peerName = "") => {
  const clean = String(peerName || "").trim().toLowerCase();
  if (!clean) return false;
  return (state.settings.knownPeers || []).some(
    (p) => String(p?.name || "").trim().toLowerCase() === clean
  );
};

export const appendPalmShareHistory = async (entry = {}) => {
  const record = {
    id: entry.id || `ps_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    direction: entry.direction === "recv" ? "recv" : "send",
    fileName: String(entry.fileName || "Unknown file"),
    sizeBytes: Number(entry.sizeBytes) || 0,
    mimeType: String(entry.mimeType || "application/octet-stream"),
    avgMBps: Number(entry.avgMBps) || 0,
    status: String(entry.status || "done"),
    savedUri: entry.savedUri ? String(entry.savedUri) : "",
    sourceDeleted: Boolean(entry.sourceDeleted),
    timestamp: Number(entry.timestamp) || Date.now(),
  };
  const nextHistory = [record, ...state.history].slice(0, MAX_HISTORY);
  state = { ...state, history: nextHistory };
  notify();
  try {
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory));
  } catch { /* non-fatal */ }
  return record;
};

export const clearPalmShareHistory = async () => {
  state = { ...state, history: [] };
  notify();
  try {
    await AsyncStorage.removeItem(HISTORY_KEY);
  } catch { /* non-fatal */ }
};
