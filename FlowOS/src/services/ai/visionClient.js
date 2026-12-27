import { Dimensions, PixelRatio } from "react-native";
import client from "./apiClient";
import { captureScreenBase64, moveMascotTo } from "../native/ui/skydiveExtrasService";
import { clickButtonByText, getScreenTree, nativeDelay, swipe, tapAt } from "../native/system/accessibility/accessibilityService";
import { MAX_FRAME_AGE_MS, getActiveSource, getLatestLiveFrame } from "./liveFrameCache";
import { captureCameraFrame } from "../camera/cameraActionBridge";
import { createStepTimer } from "../../utils/stepTimer";
import { isOfflineOnlySync } from "../offline/core/offlineModeStore";
import { recordBlockedCloudCall } from "../offline/core/localTelemetry";
import { getScreenSignature } from "../actions/recipeUtils";
import { isOverlaySelfTap } from "../visualAgent/visualSafetyGate";

const IS_DEV = typeof __DEV__ !== "undefined" && Boolean(__DEV__);
const DEFAULT_QUALITY = 50;
const DEFAULT_MAX_WIDTH = 540;
const REQUEST_TIMEOUT_MS = 10000;
const EDGE_ALLOWED_RE = /\b(?:settings|back|home|recents|nav|bar|tab|bottom|top|status|menu|profile)\b/i;

/**
 * Pure parser for /api/vision/locate responses on the client.
 * Enforces 0..1000 integer coordinates (no silent clamping to 1.000) and rejects
 * dead-edge points (y >= 985 or y <= 15) unless targeting a bar/edge item.
 */
export const resolveLocateCoords = (res, instruction = "") => {
  if (res?.ok !== true) {
    return { ok: false, reason: res?.reason || "target_not_found" };
  }
  const has1000 =
    res?.scale === 1000 &&
    Number.isFinite(Number(res?.x1000)) &&
    Number.isFinite(Number(res?.y1000));
  let x1000;
  let y1000;
  if (has1000) {
    x1000 = Math.round(Number(res.x1000));
    y1000 = Math.round(Number(res.y1000));
  } else {
    const rx = Number(res?.x);
    const ry = Number(res?.y);
    if (!Number.isFinite(rx) || !Number.isFinite(ry)) {
      return { ok: false, reason: "invalid_coordinates" };
    }
    const isLegacy01 = rx >= 0 && rx <= 1 && ry >= 0 && ry <= 1 && (res?.scale !== 1000);
    x1000 = isLegacy01 ? Math.round(rx * 1000) : Math.round(rx);
    y1000 = isLegacy01 ? Math.round(ry * 1000) : Math.round(ry);
  }
  if (x1000 < 0 || x1000 > 1000 || y1000 < 0 || y1000 > 1000) {
    return { ok: false, reason: `coords_out_of_range_${x1000}_${y1000}` };
  }
  const edgeOk = EDGE_ALLOWED_RE.test(String(instruction || "")) || EDGE_ALLOWED_RE.test(String(res?.label || ""));
  if (!edgeOk && (y1000 >= 985 || y1000 <= 15)) {
    return { ok: false, reason: `dead_edge_rejected_y${y1000}` };
  }
  return { ok: true, x: x1000 / 1000, y: y1000 / 1000, x1000, y1000 };
};

/** Pure post-action verification check (exported for unit tests). */
export const verifyScreenChanged = (beforeSig, afterSig) => {
  if (!beforeSig || !afterSig) return { verified: true, changed: true, reason: "no_signature" };
  if (beforeSig === afterSig) return { verified: false, changed: false, reason: "screen_unchanged" };
  return { verified: true, changed: true, reason: "changed" };
};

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
  maxAgeMs = MAX_FRAME_AGE_MS,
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
      // Graceful fallback to recent cached camera frame only (never leak stale frames)
      const cachedCam = getLatestLiveFrame("camera", { maxAgeMs });
      if (cachedCam && !cachedCam.isBlankOrBlack) {
        const ageMs = Math.max(0, Date.now() - (cachedCam.capturedAt || cachedCam.ts || Date.now()));
        console.log(`[vision] frame source=camera facing=${cachedCam.facing || "back"} cached=true ${cachedCam.width}x${cachedCam.height} frame_bytes=${cachedCam.bytes || 0} frame_age_ms=${ageMs}`);
        return { ok: true, base64: cachedCam.base64, width: cachedCam.width, height: cachedCam.height, source: "camera", facing: cachedCam.facing || null, frameBytes: cachedCam.bytes || 0, frameAgeMs: ageMs };
      }
      return { ok: false, reason: snap?.reason || "camera_capture_failed", source: "camera" };
    }

    const cached = getLatestLiveFrame(targetSource, { maxAgeMs });
    if (cached && !cached.isBlankOrBlack) {
      const ageMs = Math.max(0, Date.now() - (cached.capturedAt || cached.ts || Date.now()));
      const facingLabel = cached.facing || "none";
      console.log(
        `[vision] frame source=${cached.source} facing=${facingLabel} mode=${cached.mode || cached.source} ${cached.width}x${cached.height} frame_bytes=${cached.bytes || 0} frame_age_ms=${ageMs} isBlankOrBlack=false`
      );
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
    if (targetSource === "screen") {
      console.log(`[vision] stream frame stale/blank (maxAgeMs=${maxAgeMs}) — capturing fresh screenshot`);
    }
  }
  try {
    const shot = await captureScreenBase64({ quality, maxWidth });
    if (!shot?.ok || !shot?.base64) {
      return { ok: false, reason: shot?.reason || "empty_screenshot" };
    }
    const frameBytes = Math.round((shot.base64.length * 3) / 4);
    return { ok: true, base64: shot.base64, width: shot.width, height: shot.height, source: "accessibility", frameBytes, frameAgeMs: 0 };
  } catch (err) {
    return { ok: false, reason: err?.message || "capture_failed" };
  }
};

/**
 * Captures a fresh JPEG screenshot, locates the target element via Gemini Vision,
 * validates unambiguous 0..1000 coords, taps it, and verifies the screen changed.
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
  const shot = await captureCompactShot({ ...options, maxAgeMs: options.maxAgeMs ?? MAX_FRAME_AGE_MS });
  const captureFrameMs = timer.mark().dt;
  if (!shot.ok) {
    console.warn(`[vision] locateAndTap fail capture_frame_ms=${captureFrameMs} reason=${shot.reason} ${timer.mark().fmt}`);
    return { ok: false, reason: shot.reason };
  }

  try {
    const shouldVerify = options.verifyChange !== false;
    const beforeSig = shouldVerify ? getScreenSignature(await getScreenTree().catch(() => [])) : "";

    const { data: res } = await client.post(
      "/api/vision/locate",
      { imageBase64: shot.base64, instruction: cleanInstruction },
      { timeout: options.timeoutMs || REQUEST_TIMEOUT_MS }
    );
    const locateHttpMs = timer.mark().dt;

    const coords = resolveLocateCoords(res, cleanInstruction);
    if (!coords.ok) {
      console.warn(`[vision] locateAndTap fail capture_frame_ms=${captureFrameMs} locate_http_ms=${locateHttpMs} reason=${coords.reason} ${timer.mark().fmt}`);
      return { ok: false, reason: coords.reason };
    }
    const screenActive = getActiveSource() === "screen";
    if (isOverlaySelfTap({ y1000: coords.y1000, label: res?.label || "", goal: cleanInstruction, screenActive })) {
      console.warn(`[vision] locateAndTap blocked overlay self-tap y1000=${coords.y1000} label="${res?.label || ""}"`);
      return { ok: false, reason: "overlay_self_tap_blocked" };
    }

    const { width, height, scale } = getScreenSizePx();
    const px = Math.round(coords.x * width);
    const py = Math.round(coords.y * height);
    console.log(`[vision] coords grid=(${coords.x1000},${coords.y1000})/1000 screen=${width}x${height} scale=${scale.toFixed(2)} -> (${px},${py})`);
    try {
      moveMascotTo({ x: px, y: py, normalized: false, tapPulse: true }).catch(() => {});
    } catch { /* non-blocking ripple */ }
    const tapped = await tapAt(px, py);
    const tapMs = timer.mark().dt;
    if (!tapped) {
      console.warn(`[vision] locateAndTap fail tap_ms=${tapMs} reason=tap_failed (${px}, ${py}) ${timer.mark().fmt}`);
      return { ok: false, reason: "tap_failed" };
    }

    if (shouldVerify) {
      await nativeDelay(options.verifyWaitMs ?? 700);
      let afterSig = getScreenSignature(await getScreenTree().catch(() => []));
      let check = verifyScreenChanged(beforeSig, afterSig);
      const emptyBoth = !beforeSig && !afterSig;
      if (!check.verified || emptyBoth) {
        // Retry once via Accessibility node click or firmer 120ms stationary press
        const nodeLabel = String(res.label || cleanInstruction).trim();
        let retried = false;
        if (nodeLabel) retried = await clickButtonByText([nodeLabel], { skipEditable: true }).catch(() => false);
        if (!retried) await swipe(px, py, px, py, 120).catch(() => {});
        await nativeDelay(650);
        afterSig = getScreenSignature(await getScreenTree().catch(() => []));
        check = verifyScreenChanged(beforeSig, afterSig);
        if (!check.verified || (!beforeSig && !afterSig)) {
          const reason = (!beforeSig && !afterSig) ? "unverifiable_empty_tree" : "screen_unchanged";
          console.warn(`[vision] locateAndTap fail reason=${reason} (${px}, ${py}) ${timer.mark().fmt}`);
          return { ok: false, reason, x: px, y: py, label: res.label || "" };
        }
      }
    }

    if (IS_DEV) {
      console.log(`[vision] locateAndTap ok label="${res.label || cleanInstruction}" (${px}, ${py}) capture_frame_ms=${captureFrameMs} locate_http_ms=${locateHttpMs} tap_ms=${tapMs} ${timer.mark().fmt}`);
    }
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
        includeTts: Boolean(options.includeTts) && !Boolean(options.skipTts),
        ...(options.skipTts ? { skipTts: true } : {}),
        ...(options.replyLangOverride ? { replyLangOverride: options.replyLangOverride } : {}),
        visionMode,
      },
      { timeout: options.timeoutMs || REQUEST_TIMEOUT_MS }
    );
    if (res?.ok && res?.answer) {
      if (IS_DEV) {
        console.log(`[vision] askAboutScreen vision_mode=${visionMode} source=${shot.source} facing=${shot.facing || "none"} frame_bytes=${shot.frameBytes || 0} frame_age_ms=${shot.frameAgeMs ?? -1} tts_ms=${res.ttsMs || 0} ok="${String(res.answer).slice(0, 60)}"`);
      }
      return {
        ok: true,
        answer: res.answer,
        source: shot.source,
        facing: shot.facing || null,
        audioBase64: res.audioBase64 || null,
        mimeType: res.mimeType || null,
        lipSync: res.lipSync || null,
        ttsMs: Number(res.ttsMs) || 0,
        ttsSkipped: Boolean(res.ttsSkipped),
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
