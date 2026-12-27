import {
  clickButtonByText,
  getScreenTree,
  globalAction,
  launchAppByPackage,
  nativeDelay,
  tapAt,
  typeText,
} from "../native/system/accessibility/accessibilityService";
import {
  addOverlayStopListener,
  canDrawOverlays,
  clearHighlight,
  hideOverlay,
  showHighlight,
  showStatusPill,
} from "../native/ui/skydiveExtrasService";
import { speakFallback, stopFallback } from "../native/voice/voiceService";

const DEFAULT_PAUSE_MS = 950;

const nodeText = (n) => `${n?.text || ""} ${n?.contentDescription || ""}`.trim();
const matchesLabel = (n, q) => nodeText(n).toLowerCase().includes(String(q || "").trim().toLowerCase());

const findNodeByText = (nodes = [], query = "") => {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  const exact = nodes.find((n) => {
    const t = String(n?.text || "").trim().toLowerCase();
    const d = String(n?.contentDescription || "").trim().toLowerCase();
    return t === q || d === q;
  });
  return exact || nodes.find((n) => matchesLabel(n, q)) || null;
};

const getCenter = (node) => {
  if (Number.isFinite(node?.cx) && Number.isFinite(node?.cy) && (node.cx > 0 || node.cy > 0)) {
    return { x: node.cx, y: node.cy, normalized: false };
  }
  if (node?.bounds) {
    const x = Math.round((Number(node.bounds.left) + Number(node.bounds.right)) / 2);
    const y = Math.round((Number(node.bounds.top) + Number(node.bounds.bottom)) / 2);
    return { x, y, normalized: false };
  }
  return null;
};

/**
 * Finds the best toggle state matching `query` by checking `isChecked` on the matched
 * node or a nearby switch/checkbox row sharing roughly the same vertical band.
 */
const findToggleNode = (nodes = [], query = "") => {
  const labelNode = findNodeByText(nodes, query);
  if (labelNode && typeof labelNode.isChecked === "boolean" && String(labelNode.className || "").toLowerCase().includes("switch")) {
    return { targetNode: labelNode, checked: labelNode.isChecked };
  }
  if (labelNode?.bounds) {
    const labelCy = (Number(labelNode.bounds.top) + Number(labelNode.bounds.bottom)) / 2;
    const nearbySwitch = nodes.find((n) => {
      if (!n?.bounds) return false;
      const cls = String(n.className || "").toLowerCase();
      if (!cls.includes("switch") && !cls.includes("checkbox") && !cls.includes("toggle")) return false;
      const cy = (Number(n.bounds.top) + Number(n.bounds.bottom)) / 2;
      return Math.abs(cy - labelCy) < 110;
    });
    if (nearbySwitch) {
      return { targetNode: nearbySwitch, checked: Boolean(nearbySwitch.isChecked) };
    }
  }
  if (labelNode) {
    return { targetNode: labelNode, checked: Boolean(labelNode.isChecked) };
  }
  return null;
};

/**
 * Runs an interactive step-by-step automation loop.
 * - mode: "guided" (status pill + TTS narration + highlight ring) | "fast" (no delays/narration)
 * - Pressing the floating overlay Stop button aborts immediately and cleans up.
 */
export const runGuidedFix = async (
  steps = [],
  { mode = "guided", title = "FlowOS Guided Fix", pauseMs = DEFAULT_PAUSE_MS, lang = "hi-IN" } = {}
) => {
  const isGuided = mode !== "fast";
  const totalSteps = Array.isArray(steps) ? steps.length : 0;
  if (totalSteps === 0) {
    return { ok: true, completedSteps: 0, totalSteps: 0 };
  }

  let aborted = false;
  let completedSteps = 0;
  let overlayAllowed = false;

  const unsubStop = addOverlayStopListener(() => {
    aborted = true;
    clearHighlight();
    stopFallback();
    hideOverlay();
  });

  const narrate = async (text) => {
    if (!isGuided || !text || aborted) return;
    await speakFallback(text, lang);
  };

  const highlightFor = async ({ x, y, normalized = false, label = null }) => {
    if (!isGuided || !overlayAllowed || aborted) return;
    await showHighlight({ x, y, radiusPx: 58, label, normalized });
    await nativeDelay(pauseMs);
    await clearHighlight();
  };

  try {
    if (isGuided) {
      overlayAllowed = await canDrawOverlays();
      if (overlayAllowed) await showStatusPill(title);
    }

    for (let i = 0; i < totalSteps; i += 1) {
      if (aborted) {
        return { ok: false, aborted: true, completedSteps, totalSteps, failedStep: i, reason: "user_stopped" };
      }

      const step = steps[i];
      if (!step || typeof step !== "object") continue;

      if (step.say) await narrate(step.say);
      if (aborted) {
        return { ok: false, aborted: true, completedSteps, totalSteps, failedStep: i, reason: "user_stopped" };
      }

      switch (step.op) {
        case "launch": {
          const ok = await launchAppByPackage(step.packageName);
          if (!ok) return { ok: false, completedSteps, totalSteps, failedStep: i, reason: "launch_failed" };
          await nativeDelay(isGuided ? 700 : 450);
          break;
        }

        case "wait": {
          await nativeDelay(Number(step.ms) || 500);
          break;
        }

        case "type": {
          const ok = await typeText(String(step.value || ""));
          if (!ok) return { ok: false, completedSteps, totalSteps, failedStep: i, reason: "type_failed" };
          await nativeDelay(300);
          break;
        }

        case "back": {
          await globalAction("BACK");
          await nativeDelay(300);
          break;
        }

        case "tap": {
          if (typeof step.x === "number" && typeof step.y === "number") {
            const norm = step.normalized !== false;
            await highlightFor({ x: step.x, y: step.y, normalized: norm, label: step.label || null });
            if (aborted) return { ok: false, aborted: true, completedSteps, totalSteps, failedStep: i, reason: "user_stopped" };
            await tapAt(step.x, step.y);
            await nativeDelay(350);
            break;
          }

          const nodes = await getScreenTree();
          const matched = findNodeByText(nodes, step.text);
          if (!matched) {
            const fallbackOk = step.text ? await clickButtonByText([step.text], { skipEditable: false }) : false;
            if (!fallbackOk) {
              return { ok: false, completedSteps, totalSteps, failedStep: i, reason: `text_not_found:${step.text || ""}` };
            }
            await nativeDelay(350);
            break;
          }

          const center = getCenter(matched);
          if (center) {
            await highlightFor({ ...center, label: step.label || step.text || null });
            if (aborted) return { ok: false, aborted: true, completedSteps, totalSteps, failedStep: i, reason: "user_stopped" };
            await tapAt(center.x, center.y);
          } else {
            await clickButtonByText([step.text], { skipEditable: false });
          }
          await nativeDelay(350);
          break;
        }

        case "checkToggle": {
          const nodes = await getScreenTree();
          const found = findToggleNode(nodes, step.match);
          if (!found) {
            return { ok: false, completedSteps, totalSteps, failedStep: i, reason: `toggle_not_found:${step.match}` };
          }
          const desired = Boolean(step.desiredState);
          const center = getCenter(found.targetNode);

          if (center) {
            await highlightFor({
              ...center,
              label: found.checked === desired ? `${step.match} already ${desired ? "ON" : "OFF"}` : `Set ${step.match} ${desired ? "ON" : "OFF"}`,
            });
          }
          if (aborted) return { ok: false, aborted: true, completedSteps, totalSteps, failedStep: i, reason: "user_stopped" };

          if (found.checked !== desired) {
            if (center) await tapAt(center.x, center.y);
            else await clickButtonByText([step.match], { skipEditable: true });
            await nativeDelay(450);

            const verifyNodes = await getScreenTree();
            const verified = findToggleNode(verifyNodes, step.match);
            const verifiedOk = verified ? verified.checked === desired : true;
            if (!verifiedOk) {
              return { ok: false, completedSteps, totalSteps, failedStep: i, reason: "toggle_verify_failed" };
            }
            await narrate(`${step.match} ab ${desired ? "ON" : "OFF"} ho gaya hai.`);
          } else {
            await narrate(`${step.match} pehle se ${desired ? "ON" : "OFF"} hai.`);
          }
          break;
        }

        default:
          return { ok: false, completedSteps, totalSteps, failedStep: i, reason: `unsupported_op:${step.op}` };
      }

      completedSteps += 1;
    }

    return { ok: true, aborted: false, completedSteps, totalSteps };
  } catch (err) {
    return {
      ok: false,
      aborted,
      completedSteps,
      totalSteps,
      reason: err?.message || "guided_fix_error",
    };
  } finally {
    clearHighlight();
    hideOverlay();
    unsubStop();
  }
};
