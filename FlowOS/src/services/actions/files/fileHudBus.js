/**
 * Lightweight EventEmitter for Jarvis File Operations HUD + cross-app status pill.
 * Zero useSessionStore imports (prevents Metro require cycles).
 */
let hudState = {
  visible: false,
  mode: "idle", // "idle" | "scanning" | "results" | "transferring" | "renamed" | "editing" | "confirm_required" | "reverted" | "error"
  title: "",
  subtitle: "",
  items: [],
  source: "",
  target: "",
  oldName: "",
  newName: "",
  extKept: false,
  diffText: "",
  canUndo: false,
  undoLabel: "",
  needsPermission: false,
  pendingType: "",
  pendingPath: "",
  ts: 0,
};

const listeners = new Set();
let autoHideTimer = null;

const notify = () => {
  const snap = getFileHudState();
  listeners.forEach((cb) => {
    try { cb(snap); } catch { /* safe ignore */ }
  });
};

export const getFileHudState = () => ({
  ...hudState,
  items: Array.isArray(hudState.items) ? [...hudState.items] : [],
});

export const getFileOverlayPill = () => {
  if (!hudState.visible || hudState.mode === "idle") return null;
  if (hudState.mode === "scanning") return `Files · ${hudState.title || "Scanning…"}`;
  if (hudState.mode === "transferring") return `Files · ${hudState.title || "Transferring…"}`;
  if (hudState.mode === "confirm_required") return "Files · Confirm action";
  if (hudState.mode === "renamed") return `Renamed → ${hudState.newName}`;
  if (hudState.mode === "reverted") return "Files · Reverted";
  return null;
};

export const subscribeFileHud = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const clearFileHud = () => {
  if (autoHideTimer) { clearTimeout(autoHideTimer); autoHideTimer = null; }
  hudState = {
    visible: false,
    mode: "idle",
    title: "",
    subtitle: "",
    items: [],
    source: "",
    target: "",
    oldName: "",
    newName: "",
    extKept: false,
    diffText: "",
    canUndo: false,
    undoLabel: "",
    needsPermission: false,
    pendingType: "",
    pendingPath: "",
    ts: Date.now(),
  };
  notify();
};

export const emitFileHud = (patch = {}, autoHideMs = 0) => {
  if (autoHideTimer) { clearTimeout(autoHideTimer); autoHideTimer = null; }
  hudState = {
    ...hudState,
    ...patch,
    visible: true,
    ts: Date.now(),
  };
  notify();
  if (autoHideMs > 0) {
    autoHideTimer = setTimeout(() => {
      clearFileHud();
    }, autoHideMs);
  }
};
