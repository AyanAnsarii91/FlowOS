import { clickButtonByText, isEnabled as isAccessibilityEnabled, scroll } from "../../native/accessibilityService";

const MEDIA_LABELS = {
  PLAY: ["Play", "Resume", "चलाएं"],
  PAUSE: ["Pause", "रोकें"],
  NEXT: ["Next", "Next track", "Skip", "अगला"],
  PREVIOUS: ["Previous", "Prev", "पिछला"],
};

/**
 * MEDIA_CONTROL recipe: Play/Pause, Next, Previous via Accessibility UI matching.
 */
export const runMediaRecipe = async (params = {}) => {
  const cmd = String(params.command || params.action || "PLAY").trim().toUpperCase();
  console.log(`[recipe:media] Command="${cmd}"`);

  if (!(await isAccessibilityEnabled())) {
    return { ok: false, message: "Please enable FlowOS Accessibility for media controls." };
  }

  if (cmd === "NEXT_REEL" || cmd === "NEXT_VIDEO") {
    const ok = await scroll("down");
    return { ok, message: ok ? "Next video." : "Couldn't scroll to next video." };
  }

  const labels = MEDIA_LABELS[cmd];
  if (!labels) {
    return { ok: false, message: `Unsupported media command: ${cmd}.` };
  }

  const clicked = await clickButtonByText(labels, { skipEditable: true });
  return {
    ok: clicked,
    message: clicked ? `Media ${cmd.toLowerCase()}.` : `Couldn't find a ${cmd.toLowerCase()} control on screen.`,
  };
};
