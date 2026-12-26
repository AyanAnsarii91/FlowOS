import {
  addScreenStreamStateListener,
  isStreaming as isScreenStreaming,
  startScreenStream,
  stopScreenStream,
} from "./screenStreamService";

/**
 * High-level Screen Share service wrapping FlowScreenStreamService (MediaProjection).
 * Safe no-op / try-catch fallback when unavailable on older builds.
 */
export const startScreenShare = async (options = {}) => {
  try {
    return await startScreenStream(options);
  } catch (err) {
    console.warn("[ScreenShare] start error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "start_failed" };
  }
};

export const stopScreenShare = async () => {
  try {
    return await stopScreenStream();
  } catch (err) {
    console.warn("[ScreenShare] stop error:", err?.message || String(err));
    return { ok: false, reason: err?.message || "stop_failed" };
  }
};

export const getScreenShareState = async () => {
  try {
    const res = await isScreenStreaming();
    return { ok: Boolean(res?.ok), active: Boolean(res?.streaming) };
  } catch {
    return { ok: false, active: false };
  }
};

export { addScreenStreamStateListener };
