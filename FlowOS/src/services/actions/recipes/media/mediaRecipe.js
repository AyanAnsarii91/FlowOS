import { clickButtonByText, isEnabled as isAccessibilityEnabled, scroll } from "../../../native/system/accessibility/accessibilityService";
import { sendMediaKey } from "../../../native/system/device/jarvisUtilsService";

const MEDIA_KEY_MAP = {
  PLAY: "play",
  PAUSE: "pause",
  RESUME: "play",
  TOGGLE: "playPause",
  NEXT: "next",
  PREVIOUS: "previous",
  PREV: "previous",
  STOP: "stop",
};

const MEDIA_LABELS = {
  PLAY: ["Play", "Resume", "चलाएं"],
  RESUME: ["Play", "Resume", "चलाएं"],
  PAUSE: ["Pause", "रोकें"],
  TOGGLE: ["Play", "Pause", "Resume"],
  NEXT: ["Next", "Next track", "Skip", "अगला"],
  PREVIOUS: ["Previous", "Prev", "पिछला"],
  PREV: ["Previous", "Prev", "पिछला"],
  STOP: ["Stop", "रोकें"],
};

const CODE_MAP = {
  PLAY: "MEDIA_PLAYING",
  RESUME: "MEDIA_PLAYING",
  PAUSE: "MEDIA_PAUSED",
  TOGGLE: "MEDIA_TOGGLED",
  NEXT: "MEDIA_NEXT",
  PREVIOUS: "MEDIA_PREV",
  PREV: "MEDIA_PREV",
  STOP: "MEDIA_STOPPED",
};

/**
 * MEDIA_CONTROL recipe: dispatches native background media key events first
 * (controls Spotify/YouTube Music/etc. without on-screen buttons), falling back
 * to Accessibility button matching only if sendMediaKey returns !ok.
 */
export const runMediaRecipe = async (params = {}) => {
  const cmd = String(params.command || params.action || "PLAY").trim().toUpperCase();
  console.log(`[recipe:media] Command="${cmd}"`);

  if (cmd === "NEXT_REEL" || cmd === "NEXT_VIDEO") {
    const ok = await scroll("down");
    return { ok, code: ok ? "MEDIA_NEXT" : "MEDIA_ERROR", context: { command: cmd } };
  }

  const keyAction = MEDIA_KEY_MAP[cmd];
  if (!keyAction) {
    return { ok: false, code: "MEDIA_ERROR", context: { command: cmd, reason: "unsupported" } };
  }

  // Preferred path: native AudioManager.dispatchMediaKeyEvent (works in background)
  const keyRes = await sendMediaKey(keyAction);
  if (keyRes?.ok) {
    console.log(`[recipe:media] sendMediaKey("${keyAction}") ok`);
    return { ok: true, code: CODE_MAP[cmd] || "MEDIA_PLAYING", context: { command: cmd } };
  }

  // Fallback: Accessibility UI button match
  if (!(await isAccessibilityEnabled())) {
    return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Media", command: cmd } };
  }
  const clicked = await clickButtonByText(MEDIA_LABELS[cmd] || [], { skipEditable: true });
  return {
    ok: clicked,
    code: clicked ? CODE_MAP[cmd] || "MEDIA_PLAYING" : "MEDIA_ERROR",
    context: { command: cmd },
  };
};
