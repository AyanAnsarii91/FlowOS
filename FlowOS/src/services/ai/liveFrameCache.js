const FRAME_TTL_MS = 5000;
const PREVIEW_MIN_INTERVAL_MS = 900;
const PROACTIVE_CUE_COOLDOWN_MS = 12000;

let latestScreenFrame = null;
let latestCameraFrame = null;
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

const notifyPreviewListeners = (entry) => {
  if (!frameListeners.size) return;
  frameListeners.forEach((cb) => {
    try { cb(entry); } catch { /* safe ignore */ }
  });
};

export const setLiveFrame = ({ source, base64, width = 0, height = 0, facing = null }) => {
  if (!base64 || (source !== "screen" && source !== "camera")) return;
  const now = Date.now();
  const prev = source === "screen" ? latestScreenFrame : latestCameraFrame;
  const sig = computeSimpleSig(source, base64, width, height);

  // Skip identical overlapping frames to avoid redundant memory/UI churn.
  if (prev && prev.sig === sig && now - prev.ts < FRAME_TTL_MS) {
    prev.ts = now;
    return;
  }

  const entry = {
    source,
    base64,
    width: Number(width) || 0,
    height: Number(height) || 0,
    facing: facing || null,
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

/** Returns the freshest cached live frame within TTL, or null if stale/empty. */
export const getLatestLiveFrame = (preferredSource = null) => {
  const now = Date.now();
  const isFresh = (f) => Boolean(f && f.base64 && now - f.ts <= FRAME_TTL_MS);

  if (preferredSource === "camera" && isFresh(latestCameraFrame)) return latestCameraFrame;
  if (preferredSource === "screen" && isFresh(latestScreenFrame)) return latestScreenFrame;

  const screenOk = isFresh(latestScreenFrame);
  const camOk = isFresh(latestCameraFrame);
  if (screenOk && camOk) {
    return latestScreenFrame.ts >= latestCameraFrame.ts ? latestScreenFrame : latestCameraFrame;
  }
  if (screenOk) return latestScreenFrame;
  if (camOk) return latestCameraFrame;
  return null;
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
