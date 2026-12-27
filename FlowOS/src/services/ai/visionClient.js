import { Dimensions, PixelRatio } from "react-native";
import client from "./apiClient";
import { captureScreenBase64, moveMascotTo } from "../native/ui/skydiveExtrasService";
import { tapAt } from "../native/system/accessibility/accessibilityService";
import { getActiveSource, getLatestLiveFrame } from "./liveFrameCache";
import { captureCameraFrame } from "../camera/cameraActionBridge";
import { createStepTimer } from "../../utils/stepTimer";
import { isOfflineOnlySync } from "../offline/core/offlineModeStore";
import { recordBlockedCloudCall } from "../offline/core/localTelemetry";

const DEFAULT_QUALITY = 45;
const DEFAULT_MAX_WIDTH = 540;
const REQUEST_TIMEOUT_MS = 10000;

const getScreenSizePx = () => {
  const dim = Dimensions.get("screen");
  const base = dim?.width > 0 && dim?.height > 0 ? dim : Dimensions.get("window");
  const scale = Number(PixelRatio.get?.() || base?.scale || 1) || 1;
  return {
    width: Math.round((base?.width || 412) * scale),
    height: Math.round((base?.height || 915) * scale),
    scale,
  };
};

const captureCompactShot = async ({
  quality = DEFAULT_QUALITY,
  maxWidth = DEFAULT_MAX_WIDTH,
  preferLive = true,
  preferredSource = null,
} = {}) => {
  if (preferLive) {
    const targetSource = preferredSource || getActiveSource();
    if (targetSource === "camera") {
      const snap = await captureCameraFrame({ quality: 0.45 });
      if (snap?.ok && snap?.base64) {
        console.log(
          `[vision] frame source=camera facing=${snap.facing || "back"} mode=camera_${snap.facing || "back"} ${snap.width}x${snap.height} frame_bytes=${snap.frameBytes || 0} frame_age_ms=0 isBlankOrBlack=false`
        );
        return snap;
      }
      if (snap?.isBlankOrBlack) {
        console.log(`[vision] frame source=camera facing=${snap.facing || "back"} frame_bytes=${snap.frameBytes || 0} isBlankOrBlack=true`);
        return { ok: false, reason: "blank_or_drm_screen", isBlankOrBlack: true, source: "camera", facing: snap.facing || null };
      }
      // Graceful fallback to recent cached camera frame only (never leak stale screen frame)
      const cachedCam = getLatestLiveFrame("camera");
      if (cachedCam && !cachedCam.isBlankOrBlack) {
        const ageMs = Math.max(0, Date.now() - (cachedCam.capturedAt || cachedCam.ts || Date.now()));
        console.log(`[vision] frame source=camera facing=${cachedCam.facing || "back"} cached=true ${cachedCam.width}x${cachedCam.height} frame_bytes=${cachedCam.bytes || 0} frame_age_ms=${ageMs}`);
        return { ok: true, base64: cachedCam.base64, width: cachedCam.width, height: cachedCam.height, source: "camera", facing: cachedCam.facing || null, frameBytes: cachedCam.bytes || 0, frameAgeMs: ageMs };
      }
      return { ok: false, reason: snap?.reason || "camera_capture_failed", source: "camera" };
    }

    const cached = getLatestLiveFrame(targetSource);
    if (cached) {
      const ageMs = Math.max(0, Date.now() - (cached.capturedAt || cached.ts || Date.now()));
      const facingLabel = cached.facing || "none";
      console.log(
        `[vision] frame source=${cached.source} facing=${facingLabel} mode=${cached.mode || cached.source} ${cached.width}x${cached.height} frame_bytes=${cached.bytes || 0} frame_age_ms=${ageMs} isBlankOrBlack=${Boolean(cached.isBlankOrBlack)}`
      );
      if (cached.isBlankOrBlack) {
        return { ok: false, reason: "blank_or_drm_screen", isBlankOrBlack: true, frameBytes: cached.bytes || 0, source: cached.source, facing: cached.facing || null };
      }
      return {
        ok: true,
        base64: cached.base64,
        width: cached.width,
        height: cached.height,
        source: cached.source,
        facing: cached.facing || null,
        frameBytes: cached.bytes || 0,
        frameAgeMs: ageMs,
      };
    }
  }
  try {
    const shot = await captureScreenBase64({ quality, maxWidth });
    if (!shot?.ok || !shot?.base64) {
      return { ok: false, reason: shot?.reason || "empty_screenshot" };
    }
    return { ok: true, base64: shot.base64, width: shot.width, height: shot.height, source: "accessibility" };
  } catch (err) {
    return { ok: false, reason: err?.message || "capture_failed" };
  }
};

/**
 * Captures a compact JPEG screenshot, locates the target element via Gemini Vision,
 * maps normalized 0..1 coordinates to screen pixels, and taps it.
 */
export const locateAndTap = async (instruction, options = {}) => {
  const cleanInstruction = String(instruction || "").trim();
  if (!cleanInstruction) {
    return { ok: false, reason: "missing_instruction" };
  }

  if (isOfflineOnlySync()) {
    recordBlockedCloudCall("/api/vision/locate");
    return { ok: false, reason: "offline_only_no_cloud_vision" };
  }
  const timer = createStepTimer("vision:locate");
  const shot = await captureCompactShot(options);
  const captureFrameMs = timer.mark().dt;
  if (!shot.ok) {
    console.warn(`[vision] locateAndTap fail capture_frame_ms=${captureFrameMs} reason=${shot.reason} ${timer.mark().fmt}`);
    return { ok: false, reason: shot.reason };
  }

  try {
    const { data: res } = await client.post(
      "/api/vision/locate",
      { imageBase64: shot.base64, instruction: cleanInstruction },
      { timeout: options.timeoutMs || REQUEST_TIMEOUT_MS }
    );
    const locateHttpMs = timer.mark().dt;

    const x = Number(res?.x);
    const y = Number(res?.y);
    const validCoords =
      res?.ok === true &&
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      x >= 0 &&
      x <= 1 &&
      y >= 0 &&
      y <= 1;

    if (!validCoords) {
      const reason = res?.reason || "target_not_found";
      console.warn(`[vision] locateAndTap fail capture_frame_ms=${captureFrameMs} locate_http_ms=${locateHttpMs} reason=${reason} ${timer.mark().fmt}`);
      return { ok: false, reason };
    }

    const { width, height, scale } = getScreenSizePx();
    const px = Math.round(x * width);
    const py = Math.round(y * height);
    console.log(`[vision] coords norm=(${x.toFixed(3)},${y.toFixed(3)}) screen=${width}x${height} scale=${scale.toFixed(2)} scale_mode=physical_px -> (${px},${py})`);
    try {
      moveMascotTo({ x: px, y: py, normalized: false, tapPulse: true }).catch(() => {});
    } catch { /* non-blocking ripple */ }
    const tapped = await tapAt(px, py);
    const tapMs = timer.mark().dt;
    if (!tapped) {
      console.warn(`[vision] locateAndTap fail tap_ms=${tapMs} reason=tap_failed (${px}, ${py}) ${timer.mark().fmt}`);
      return { ok: false, reason: "tap_failed" };
    }

    console.log(`[vision] locateAndTap ok label="${res.label || cleanInstruction}" (${px}, ${py}) capture_frame_ms=${captureFrameMs} locate_http_ms=${locateHttpMs} tap_ms=${tapMs} ${timer.mark().fmt}`);
    return { ok: true, x: px, y: py, label: res.label || "", reason: res.reason || "located" };
  } catch (err) {
    const reason = err?.response?.data?.reason || err?.message || "network_error";
    console.warn(`[vision] locateAndTap fail reason=${reason} ${timer.mark().fmt}`);
    return { ok: false, reason };
  }
};

/**
 * Captures a compact JPEG screenshot and asks Gemini Vision a concise status question.
 */
export const askAboutScreen = async (question, options = {}) => {
  const cleanQuestion = String(question || "").trim();
  if (!cleanQuestion) {
    return { ok: false, reason: "missing_question" };
  }

  if (isOfflineOnlySync()) {
    recordBlockedCloudCall("/api/vision/ask");
    return { ok: false, reason: "offline_only_no_cloud_vision", answer: "Main abhi Offline Only mode mein hoon — cloud Vision band hai." };
  }
  const shot = await captureCompactShot(options);
  if (!shot.ok) {
    console.warn(`[vision] askAboutScreen fail reason=${shot.reason}`);
    return { ok: false, reason: shot.reason };
  }

  const visionMode =
    shot.source === "camera"
      ? (shot.facing === "front" ? "camera_front" : "camera_back")
      : (shot.source || "screen");

  try {
    const { data: res } = await client.post(
      "/api/vision/ask",
      {
        imageBase64: shot.base64,
        question: cleanQuestion,
        includeTts: Boolean(options.includeTts),
        visionMode,
      },
      { timeout: options.timeoutMs || REQUEST_TIMEOUT_MS }
    );
    if (res?.ok && res?.answer) {
      console.log(`[vision] askAboutScreen vision_mode=${visionMode} source=${shot.source} facing=${shot.facing || "none"} frame_bytes=${shot.frameBytes || 0} frame_age_ms=${shot.frameAgeMs ?? -1} tts_ms=${res.ttsMs || 0} ok="${String(res.answer).slice(0, 60)}"`);
      return {
        ok: true,
        answer: res.answer,
        source: shot.source,
        facing: shot.facing || null,
        audioBase64: res.audioBase64 || null,
        mimeType: res.mimeType || null,
        lipSync: res.lipSync || null,
        ttsMs: Number(res.ttsMs) || 0,
      };
    }
    return { ok: false, reason: res?.reason || "empty_answer" };
  } catch (err) {
    const reason = err?.response?.data?.reason || err?.message || "network_error";
    console.warn(`[vision] askAboutScreen fail reason=${reason}`);
    return { ok: false, reason };
  }
};

export { captureCompactShot };
