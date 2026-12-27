/**
 * Closed-loop Universal Skydive-Style Visual Action Agent (JS-only, zero native edits).
 * Flow: Observe -> Safety Gate -> Compress UI Tree -> Decide (/api/vision/step) ->
 *       Confirm Gate -> Narrate + Overlay Pointer -> Act -> Settle & Verify.
 */
import { Dimensions, PixelRatio } from "react-native";
import {
  getScreenTree,
  globalAction,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  scroll as performScroll,
  tapAt,
  typeText,
} from "../native/system/accessibility/accessibilityService";
import { addPanicStopListener, addUserTouchOverrideListener, performImeAction, typeTextWithClipboardFallback } from "../native/system/accessibility/skydiveControlService";
import { addOverlayStopListener, captureScreenBase64 } from "../native/ui/skydiveExtrasService";
import { animatePointer, clearAnnotations, showAnnotations } from "../native/ui/annotationOverlayService";
import { MAX_FRAME_AGE_MS, getActiveSource, getLatestLiveFrame } from "../ai/liveFrameCache";
import { compressUiTree, resolveTargetPoint } from "./uiTreeCompressor";
import { checkSensitiveScreen, isOverlaySelfTap, redactSensitiveNodes, requiresActionConfirmation } from "./visualSafetyGate";
import { requestVisualStep } from "./visualActionClient";
import { captureWithMaskFallback, isColorOsContentMasked } from "../media/mediaAliasAndMask";
import { createLoopBreaker, registerActiveVisualTask, sanitizeSpokenNarration } from "./visualVoiceBridge";

const DEFAULT_MAX_STEPS = 12;
const SETTLE_WAIT_MS = 650;
const FRESH_STREAM_MAX_AGE_MS = MAX_FRAME_AGE_MS;
const MAX_CONSECUTIVE_STUCK = 3;

let isLoopRunning = false;

const getScreenPx = () => {
  const dim = Dimensions.get("screen");
  const base = dim?.width > 0 && dim?.height > 0 ? dim : Dimensions.get("window");
  const scale = Number(PixelRatio.get?.() || base?.scale || 1) || 1;
  return {
    width: Math.max(1, Math.round((base?.width || 412) * scale)),
    height: Math.max(1, Math.round((base?.height || 915) * scale)),
  };
};

const defaultObserve = async () => {
  let streamShot = null;
  if (getActiveSource() === "screen") {
    const cached = getLatestLiveFrame("screen", { maxAgeMs: FRESH_STREAM_MAX_AGE_MS });
    if (cached && cached.base64 && !cached.isBlankOrBlack) {
      streamShot = { ok: true, base64: cached.base64, isBlankOrBlack: false, source: "stream" };
    }
  }
  const rawNodes = await getScreenTree();
  const shot = await captureWithMaskFallback({
    nodes: rawNodes,
    streamShot,
    captureScreenFn: captureScreenBase64,
    quality: 50,
    maxWidth: 540,
  });
  return { shot, rawNodes };
};

const executeStepAction = async (step, targetPoint) => {
  const action = step.action;
  if (action === "tap_node" || action === "tap_xy") {
    if (!targetPoint) return false;
    return tapAt(targetPoint.x, targetPoint.y);
  }
  if (action === "type_text") {
    if (targetPoint) {
      await tapAt(targetPoint.x, targetPoint.y);
      await nativeDelay(180);
    }
    const text = String(step.text || "");
    const ok = await typeText(text);
    return ok ? true : typeTextWithClipboardFallback(text);
  }
  if (action === "submit") {
    return performImeAction();
  }
  if (action === "scroll") {
    const dir = ["up", "down", "left", "right"].includes(step.direction) ? step.direction : "down";
    return performScroll(dir);
  }
  if (action === "back") return globalAction("BACK");
  if (action === "home") return globalAction("HOME");
  if (action === "recents") return globalAction("RECENTS");
  if (action === "open_app") {
    if (!step.appName) return false;
    return launchAppByPackage(String(step.appName));
  }
  if (action === "wait") {
    await nativeDelay(700);
    return true;
  }
  return false;
};

/**
 * Runs a single universal cross-app visual task with injected deps for pure-Node testability.
 */
export const runVisualTask = async ({
  goal = "",
  maxSteps = DEFAULT_MAX_STEPS,
  language = "hinglish",
  autoSendExplicitMessage = true,
  callbacks = {},
  abortSignal = null,
  deps = {},
} = {}) => {
  const cleanGoal = String(goal || "").trim();
  if (!cleanGoal) return { ok: false, status: "error", stepsTaken: 0, summary: "Missing goal." };
  if (isLoopRunning) {
    return { ok: false, status: "busy", stepsTaken: 0, summary: "A visual task is already running." };
  }

  const checkAcc = deps.isAccessibilityEnabled || isAccessibilityEnabled;
  const observe = deps.observe || defaultObserve;
  const reqStep = deps.requestStep || requestVisualStep;
  const execAct = deps.executeAction || executeStepAction;
  const showPtr = deps.animatePointer || animatePointer;
  const drawShapes = deps.showAnnotations || showAnnotations;
  const clearAll = deps.clearAnnotations || clearAnnotations;
  const waitMs = deps.delay || nativeDelay;
  const getDim = deps.getScreenPx || getScreenPx;
  const rawNarrate = callbacks.onNarrate || (() => {});
  const narrate = (msg) => {
    const safe = sanitizeSpokenNarration(msg);
    if (safe) rawNarrate(safe);
  };

  if (!(await checkAcc())) {
    const msg = "Screen control ke liye FlowOS Accessibility permission on karein.";
    narrate(msg);
    return { ok: false, status: "error", stepsTaken: 0, summary: msg };
  }

  isLoopRunning = true;
  let aborted = Boolean(abortSignal?.aborted);
  const onAbort = () => { aborted = true; };
  if (abortSignal?.addEventListener) abortSignal.addEventListener("abort", onAbort, { once: true });
  const unregisterMutex = registerActiveVisualTask(onAbort);
  const loopBreaker = createLoopBreaker();

  const unsubPanic = deps.skipNativeListeners ? () => {} : addPanicStopListener(() => { aborted = true; });
  const unsubStop = deps.skipNativeListeners ? () => {} : addOverlayStopListener(() => { aborted = true; });
  let touchOverride = false;
  const unsubTouch = deps.skipNativeListeners ? () => {} : addUserTouchOverrideListener(() => { touchOverride = true; aborted = true; });

  const history = [];
  let prevSig = "";
  let prevActionKey = "";
  let stuckCount = 0;
  let stepsTaken = 0;
  const { width: screenW, height: screenH } = getDim();

  try {
    for (let i = 0; i < Math.max(1, Number(maxSteps) || DEFAULT_MAX_STEPS); i += 1) {
      if (aborted) return { ok: false, status: touchOverride ? "user_override" : "aborted", stepsTaken, summary: touchOverride ? "Paused — you touched the screen." : "Stopped by user." };

      let { shot, rawNodes } = await observe();
      if (shot?.isBlankOrBlack) {
        // One brief settle retry avoids false blocks on transient app-launch black frames
        await waitMs(500);
        ({ shot, rawNodes } = await observe());
      }
      if (!shot?.ok || !shot?.base64) {
        if (shot?.isBlankOrBlack || isColorOsContentMasked(rawNodes)) {
          const msg = "Is app par Realme ki privacy masking active hai, screen capture hidden hai.";
          narrate(msg);
          return { ok: false, status: "blocked", stepsTaken, summary: msg, narratedInLoop: true };
        }
        return { ok: false, status: "error", stepsTaken, summary: "Screenshot nahi le paya.", narratedInLoop: false };
      }

      const tree = compressUiTree(rawNodes, { screenWidthPx: screenW, screenHeightPx: screenH, maxNodes: 75 });
      const safety = checkSensitiveScreen({
        foregroundPackage: tree.foregroundPackage,
        nodes: tree.nodes,
        isBlankOrBlack: Boolean(shot.isBlankOrBlack),
      });
      if (safety.blocked) {
        narrate(safety.userMessage);
        return { ok: false, status: "blocked", stepsTaken, summary: safety.userMessage };
      }

      // Redact password/OTP values before uploading compactText
      const safeTree = compressUiTree(redactSensitiveNodes(tree.nodes), {
        screenWidthPx: screenW,
        screenHeightPx: screenH,
        maxNodes: 75,
      });

      // Stuck-screen detection (same signature + same action consecutively)
      if (i > 0 && tree.screenSignature === prevSig) {
        stuckCount += 1;
        if (stuckCount >= MAX_CONSECUTIVE_STUCK) {
          const msg = "Screen badal nahi rahi, isliye main ruk gaya.";
          narrate(msg);
          return { ok: false, status: "stuck", stepsTaken, summary: msg };
        }
      } else {
        stuckCount = 0;
      }

      const stepHistory = stuckCount >= 2
        ? [...history.slice(-2), { action: "hint", note: "Screen did not change after previous action. Try a different element or scroll." }]
        : history.slice(-3);

      const step = await reqStep({
        goal: cleanGoal,
        imageBase64: shot.base64,
        uiTreeText: safeTree.compactText,
        foregroundPackage: tree.foregroundPackage,
        history: stepHistory,
        stepIndex: i,
        maxSteps,
        language,
      });

      if (aborted) return { ok: false, status: touchOverride ? "user_override" : "aborted", stepsTaken, summary: touchOverride ? "Paused — you touched the screen." : "Stopped by user." };
      if (!step?.ok) {
        const msg = step?.offline
          ? "Cross-app visual control ke liye internet aur Cloud mode chahiye."
          : (step?.reason || "Vision step failed.");
        narrate(msg);
        return { ok: false, status: "error", stepsTaken, summary: msg };
      }

      if (step.action === "done" || step.done === true) {
        const msg = step.narration || "Ho gaya!";
        narrate(msg);
        return { ok: true, status: "done", stepsTaken, summary: msg, narratedInLoop: true };
      }
      if (step.action === "fail") {
        const msg = step.failReason || step.narration || "Ye task complete nahi ho paya.";
        narrate(msg);
        return { ok: false, status: "error", stepsTaken, summary: msg, narratedInLoop: true };
      }

      const targetPoint = resolveTargetPoint(step, tree.nodeMap, screenW, screenH);
      if (
        (step.action === "tap_node" || step.action === "tap_xy") &&
        isOverlaySelfTap({
          y1000: targetPoint ? Math.round((targetPoint.y / screenH) * 1000) : step.y,
          label: targetPoint?.node?.text || targetPoint?.node?.contentDescription || "",
          targetPackage: targetPoint?.node?.packageName || "",
          goal: cleanGoal,
          screenActive: getActiveSource() === "screen",
        })
      ) {
        const msg = "FlowOS overlay button par tap rok diya gaya.";
        narrate(msg);
        return { ok: false, status: "blocked", stepsTaken, summary: msg, narratedInLoop: true };
      }
      const loopCheck = loopBreaker.recordAndCheck({
        action: step.action,
        targetKey: `${step.nodeId ?? ""}:${step.x ?? ""}:${step.y ?? ""}`,
        pkg: tree.foregroundPackage,
        screenSig: tree.screenSignature,
        narration: step.narration || "",
      });
      if (loopCheck.loopDetected) {
        const msg = "Ek hi step repeat ho raha tha, isliye main ruk gaya.";
        narrate(msg);
        return { ok: false, status: "loop_stopped", stepsTaken, summary: msg, narratedInLoop: true };
      }
      const confirmGate = requiresActionConfirmation(step, targetPoint?.node || null, {
        goal: cleanGoal,
        autoSendExplicitMessage,
      });
      if (confirmGate.needsConfirm) {
        const hasInteractive = typeof callbacks.confirmAction === "function";
        if (!hasInteractive) narrate(confirmGate.spokenPrompt);
        const approved = hasInteractive
          ? Boolean(await callbacks.confirmAction({ step, reason: confirmGate.reason, prompt: confirmGate.spokenPrompt }))
          : false;
        if (!approved || aborted) {
          return { ok: false, status: "aborted", stepsTaken, summary: "Action cancelled before confirmation.", narratedInLoop: true };
        }
      }

      if (step.narration) narrate(step.narration);

      if (targetPoint && (step.action === "tap_node" || step.action === "tap_xy" || step.action === "type_text")) {
        try {
          showPtr(screenW * 0.5, screenH * 0.85, targetPoint.x, targetPoint.y, { durationMs: 240, showTapRipple: true, normalized: false }).catch(() => {});
          drawShapes([{ type: "circle", x: targetPoint.x, y: targetPoint.y, radius: 42, normalized: false, ttlMs: 900 }]).catch(() => {});
        } catch { /* non-blocking overlay */ }
        await waitMs(220);
      }

      if (aborted) return { ok: false, status: touchOverride ? "user_override" : "aborted", stepsTaken, summary: touchOverride ? "Paused — you touched the screen." : "Stopped by user." };

      prevSig = tree.screenSignature;
      prevActionKey = `${step.action}:${step.nodeId ?? ""}:${step.x ?? ""}:${step.y ?? ""}`;
      stepsTaken += 1;
      await execAct(step, targetPoint);
      history.push({ action: step.action, nodeId: step.nodeId ?? null, narration: step.narration || "", key: prevActionKey });

      await waitMs(SETTLE_WAIT_MS);
    }

    const msg = "Max steps complete ho gaye; task ruk gaya.";
    narrate(msg);
    return { ok: false, status: "max_steps", stepsTaken, summary: msg };
  } finally {
    isLoopRunning = false;
    unregisterMutex?.();
    if (abortSignal?.removeEventListener) abortSignal.removeEventListener("abort", onAbort);
    try { unsubPanic?.(); } catch { /* safe ignore */ }
    try { unsubStop?.(); } catch { /* safe ignore */ }
    try { unsubTouch?.(); } catch { /* safe ignore */ }
    try { clearAll(); } catch { /* safe ignore */ }
  }
};

export const isVisualTaskRunning = () => isLoopRunning;
