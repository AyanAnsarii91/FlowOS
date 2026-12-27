const FRAME_TTL_MS = 5000;
export const MAX_FRAME_AGE_MS = 1500;
const PREVIEW_MIN_INTERVAL_MS = 900;
const PROACTIVE_CUE_COOLDOWN_MS = 12000;
const BLANK_FRAME_BYTES_HEURISTIC = 2500; // Calibrate via [vision] frame_bytes logs on device

let latestScreenFrame = null;
let latestCameraFrame = null;
let screenShareActiveFlag = false;
let screenShareModeFlag = "none";
let cameraActiveFlag = false;
let cameraFacingFlag = "back";
let activeSourceFlag = "none";
let lastCueSig = "";
let lastCueAt = 0;
let lastNotifyAt = 0;
let lastNotifiedSig = "";
const frameListeners = new Set();

const computeSimpleSig = (source, base64, width, height) => {
  const len = base64 ? base64.length : 0;
  const head = base64 ? base64.slice(0, 24) : "";
  const mid = base64 && len > 200 ? base64.slice(Math.floor(len / 2), Math.floor(len / 2) + 24) : "";
  return `${source}:${width}x${height}:${len}:${head}:${mid}`;
};

const estimateBytes = (base64) => (base64 ? Math.round((base64.length * 3) / 4) : 0);

const notifyPreviewListeners = (entry) => {
  if (!frameListeners.size) return;
  frameListeners.forEach((cb) => {
    try { cb(entry); } catch { /* safe ignore */ }
  });
};

const recomputeActiveSource = () => {
  if (cameraActiveFlag) activeSourceFlag = "camera";
  else if (screenShareActiveFlag) activeSourceFlag = "screen";
  else activeSourceFlag = "none";
};

export const setCameraState = (active, facing = null) => {
  const next = Boolean(active);
  cameraActiveFlag = next;
  if (facing === "front" || facing === "back") cameraFacingFlag = facing;
  recomputeActiveSource();
  if (!next) {
    latestCameraFrame = null;
    lastNotifiedSig = "";
    lastNotifyAt = 0;
    notifyPreviewListeners(getLatestLiveFrame());
  }
};

export const getActiveSource = () => {
  if (activeSourceFlag === "camera" || activeSourceFlag === "screen") return activeSourceFlag;
  return null;
};

export const setScreenShareActive = (active, mode = "entire_screen") => {
  const next = Boolean(active);
  screenShareActiveFlag = next;
  screenShareModeFlag = next ? mode : "none";
  recomputeActiveSource();
  if (!next) {
    latestScreenFrame = null;
    lastNotifiedSig = "";
    lastNotifyAt = 0;
    notifyPreviewListeners(getLatestLiveFrame());
  }
};

export const setLiveFrame = ({ source, base64, width = 0, height = 0, facing = null, mode = null }) => {
  if (!base64 || (source !== "screen" && source !== "camera")) return;
  const now = Date.now();
  const prev = source === "screen" ? latestScreenFrame : latestCameraFrame;
  const sig = computeSimpleSig(source, base64, width, height);

  // Skip identical overlapping frames without wiping lastGoodFrame or resetting capturedAt.
  if (prev && prev.sig === sig) {
    prev.ts = now;
    return;
  }

  const bytes = estimateBytes(base64);
  const entry = {
    source,
    base64,
    width: Number(width) || 0,
    height: Number(height) || 0,
    facing: facing || null,
    mode: mode || (source === "screen" ? (screenShareModeFlag !== "none" ? screenShareModeFlag : "screen") : "camera"),
    bytes,
    isBlankOrBlack: bytes > 0 && bytes < BLANK_FRAME_BYTES_HEURISTIC,
    capturedAt: now,
    ts: now,
    sig,
  };
  if (source === "screen") latestScreenFrame = entry;
  else latestCameraFrame = entry;

  if (frameListeners.size && sig !== lastNotifiedSig && now - lastNotifyAt >= PREVIEW_MIN_INTERVAL_MS) {
    lastNotifyAt = now;
    lastNotifiedSig = sig;
    notifyPreviewListeners(entry);
  }
};

/** Subscribe solely to throttled preview frame updates (decoupled from FlowScreen state). */
export const subscribeLiveFrame = (cb) => {
  if (typeof cb !== "function") return () => {};
  frameListeners.add(cb);
  return () => {
    frameListeners.delete(cb);
  };
};

/**
 * Returns the freshest cached live frame.
 * When options.maxAgeMs is provided (e.g. MAX_FRAME_AGE_MS for grounding/actions),
 * stale frames older than maxAgeMs are rejected so callers capture a fresh frame.
 * Preview UI callers omitting maxAgeMs still retain lastGoodFrame while active.
 */
export const getLatestLiveFrame = (preferredSource = null, options = {}) => {
  const now = Date.now();
  const maxAgeMs =
    typeof options?.maxAgeMs === "number" && Number.isFinite(options.maxAgeMs) && options.maxAgeMs >= 0
      ? options.maxAgeMs
      : null;
  const isFresh = (f) => {
    if (!f || !f.base64) return false;
    if (maxAgeMs !== null) {
      return now - (f.capturedAt || f.ts || 0) <= maxAgeMs;
    }
    if (f.source === "screen" && screenShareActiveFlag) return true;
    if (f.source === "camera" && cameraActiveFlag) return true;
    return now - f.ts <= FRAME_TTL_MS;
  };

  const target = preferredSource || (activeSourceFlag !== "none" ? activeSourceFlag : null);
  if (target === "camera") return isFresh(latestCameraFrame) ? latestCameraFrame : null;
  if (target === "screen") return isFresh(latestScreenFrame) ? latestScreenFrame : null;

  const screenOk = isFresh(latestScreenFrame);
  const camOk = isFresh(latestCameraFrame);
  if (screenOk && camOk) {
    return latestScreenFrame.ts >= latestCameraFrame.ts ? latestScreenFrame : latestCameraFrame;
  }
  if (screenOk) return latestScreenFrame;
  if (camOk) return latestCameraFrame;
  return null;
};

export const getLiveFrameMeta = () => {
  const target = activeSourceFlag !== "none" ? activeSourceFlag : null;
  const f = getLatestLiveFrame(target);
  if (!f) {
    return {
      screenShareActive: screenShareActiveFlag,
      screenShareMode: screenShareModeFlag,
      cameraActive: cameraActiveFlag,
      cameraFacing: cameraFacingFlag,
      activeSource: activeSourceFlag,
      source: target || "none",
      facing: cameraActiveFlag ? cameraFacingFlag : null,
      frameAgeMs: -1,
      frameBytes: 0,
      isBlankOrBlack: false,
    };
  }
  return {
    screenShareActive: screenShareActiveFlag,
    screenShareMode: screenShareModeFlag !== "none" ? screenShareModeFlag : f.mode,
    cameraActive: cameraActiveFlag,
    cameraFacing: cameraFacingFlag,
    activeSource: activeSourceFlag,
    source: f.source,
    facing: f.facing || (f.source === "camera" ? cameraFacingFlag : null),
    frameAgeMs: Math.max(0, Date.now() - (f.capturedAt || f.ts)),
    frameBytes: f.bytes || 0,
    isBlankOrBlack: Boolean(f.isBlankOrBlack),
  };
};

export const clearLiveFrame = (source = null) => {
  if (!source || source === "screen") latestScreenFrame = null;
  if (!source || source === "camera") latestCameraFrame = null;
  lastNotifiedSig = "";
  lastNotifyAt = 0;
  notifyPreviewListeners(getLatestLiveFrame());
};

/** Bounded proactive cue gate: returns true only on signature change after cooldown. */
export const shouldEmitProactiveCue = (sig) => {
  if (!sig) return false;
  const now = Date.now();
  if (sig === lastCueSig) return false;
  if (now - lastCueAt < PROACTIVE_CUE_COOLDOWN_MS) return false;
  lastCueSig = sig;
  lastCueAt = now;
  return true;
};
