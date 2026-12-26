import { Dimensions } from "react-native";
import client from "./apiClient";
import { captureScreenBase64, moveMascotTo } from "../native/ui/skydiveExtrasService";
import { tapAt } from "../native/system/accessibilityService";
import { getLatestLiveFrame } from "./liveFrameCache";

const DEFAULT_QUALITY = 45;
const DEFAULT_MAX_WIDTH = 540;
const REQUEST_TIMEOUT_MS = 10000;

const getScreenSize = () => {
  const screen = Dimensions.get("screen");
  if (screen?.width > 0 && screen?.height > 0) return screen;
  return Dimensions.get("window");
};

const captureCompactShot = async ({
  quality = DEFAULT_QUALITY,
  maxWidth = DEFAULT_MAX_WIDTH,
  preferLive = true,
  preferredSource = null,
} = {}) => {
  if (preferLive) {
    const cached = getLatestLiveFrame(preferredSource);
    if (cached) {
      console.log(`[vision] using cached live frame source=${cached.source} (${cached.width}x${cached.height})`);
      return { ok: true, base64: cached.base64, width: cached.width, height: cached.height, source: cached.source };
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

  const shot = await captureCompactShot(options);
  if (!shot.ok) {
    console.warn(`[vision] locateAndTap fail reason=${shot.reason}`);
    return { ok: false, reason: shot.reason };
  }

  try {
    const { data: res } = await client.post(
      "/api/vision/locate",
      { imageBase64: shot.base64, instruction: cleanInstruction },
      { timeout: options.timeoutMs || REQUEST_TIMEOUT_MS }
    );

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
      console.warn(`[vision] locateAndTap fail reason=${reason}`);
      return { ok: false, reason };
    }

    const { width, height } = getScreenSize();
    const px = Math.round(x * width);
    const py = Math.round(y * height);
    try {
      moveMascotTo({ x: px, y: py, normalized: false, tapPulse: true }).catch(() => {});
    } catch { /* non-blocking ripple */ }
    const tapped = await tapAt(px, py);
    if (!tapped) {
      console.warn(`[vision] locateAndTap fail reason=tap_failed (${px}, ${py})`);
      return { ok: false, reason: "tap_failed" };
    }

    console.log(`[vision] locateAndTap ok label="${res.label || cleanInstruction}" (${px}, ${py})`);
    return { ok: true, x: px, y: py, label: res.label || "", reason: res.reason || "located" };
  } catch (err) {
    const reason = err?.response?.data?.reason || err?.message || "network_error";
    console.warn(`[vision] locateAndTap fail reason=${reason}`);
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

  const shot = await captureCompactShot(options);
  if (!shot.ok) {
    console.warn(`[vision] askAboutScreen fail reason=${shot.reason}`);
    return { ok: false, reason: shot.reason };
  }

  try {
    const { data: res } = await client.post(
      "/api/vision/ask",
      { imageBase64: shot.base64, question: cleanQuestion },
      { timeout: options.timeoutMs || REQUEST_TIMEOUT_MS }
    );
    if (res?.ok && res?.answer) {
      console.log(`[vision] askAboutScreen ok="${String(res.answer).slice(0, 60)}"`);
      return { ok: true, answer: res.answer };
    }
    return { ok: false, reason: res?.reason || "empty_answer" };
  } catch (err) {
    const reason = err?.response?.data?.reason || err?.message || "network_error";
    console.warn(`[vision] askAboutScreen fail reason=${reason}`);
    return { ok: false, reason };
  }
};

export { captureCompactShot };
