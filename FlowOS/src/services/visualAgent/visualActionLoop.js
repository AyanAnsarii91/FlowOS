/**
 * Closed-loop Universal Autonomous Visual Agent:
 * Atomic captureFrameAndTree -> Safety Gate -> Set-of-Mark [1..N] ->
 * /api/vision/step -> Exact Coord Mapping -> Native Gestures -> Self-Correction Retry.
 */
import { Dimensions, PixelRatio } from "react-native";
import {
  batchTapSequence,
  clickNodeById,
  dragFromTo,
  getScreenTree,
  globalAction,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  longPressAt,
  nativeDelay,
  scroll as performScroll,
  swipe,
  tapAt,
  typeText,
} from "../native/system/accessibility/accessibilityService";
import {
  addPanicStopListener,
  addUserTouchOverrideListener,
  captureFrameAndTree,
  clickNearestClickable,
  performImeAction,
  tapAtWithResult,
  typeTextWithClipboardFallback,
} from "../native/system/accessibility/skydiveControlService";
import { addOverlayStopListener, captureScreenBase64 } from "../native/ui/skydiveExtrasService";
import { animatePointer, clearAnnotations, showAnnotations } from "../native/ui/annotationOverlayService";
import { MAX_FRAME_AGE_MS, getActiveSource, getLatestLiveFrame } from "../ai/liveFrameCache";
import { compressUiTree } from "./uiTreeCompressor";
import { checkSensitiveScreen, isOverlaySelfTap, redactSensitiveNodes, requiresActionConfirmation } from "./visualSafetyGate";
import { requestVisualStep } from "./visualActionClient";
import { captureWithMaskFallback, isColorOsContentMasked } from "../media/mediaAliasAndMask";
import { createLoopBreaker, registerActiveVisualTask, sanitizeSpokenNarration } from "./visualVoiceBridge";
import { normalizeGeometry, resolveStepTargets } from "../autonomousAgent/coordMapper";
import {
  buildFailureFeedback,
  computeNudgePoints,
  computeScreenHash,
  evaluateTransition,
  executeUnifiedVisualAction,
} from "../autonomousAgent/selfCorrectionEngine";
import { beginVisualTaskBusy, endVisualTaskBusy } from "../autonomousAgent/autonomousContextBridge";

const DEFAULT_MAX_STEPS = 14;
const SETTLE_WAIT_MS = 520;
const FRESH_STREAM_MAX_AGE_MS = MAX_FRAME_AGE_MS;
const MAX_SELF_CORRECTIONS = 2;

let isLoopRunning = false;

const getFallbackGeometry = () => {
  const dim = Dimensions.get("screen");
  const base = dim?.width > 0 && dim?.height > 0 ? dim : Dimensions.get("window");
  const scale = Number(PixelRatio.get?.() || base?.scale || 1) || 1;
  return normalizeGeometry({
    screenWidth: Math.round((base?.width || 412) * scale),
    screenHeight: Math.round((base?.height || 915) * scale),
  });
};

const defaultObserve = async () => {
  // 1. Atomic Accessibility captureFrameAndTree() (API 30+ fresh frame + multi-window tree + exact geometry)
  const snap = await captureFrameAndTree({ maxNodes: 140, quality: 52, maxWidth: 540 }).catch(() => null);
  const rawNodes = Array.isArray(snap?.nodes) && snap.nodes.length > 0 ? snap.nodes : await getScreenTree();
  const geometry = normalizeGeometry(snap?.screenWidth > 0 ? snap : getFallbackGeometry());

  if (snap?.ok && snap?.base64) {
    return {
      shot: { ok: true, base64: snap.base64, isBlankOrBlack: false, source: "a11y_atomic", width: geometry.imgWidth, height: geometry.imgHeight },
      rawNodes,
      geometry,
    };
  }

  let streamShot = null;
  if (getActiveSource() === "screen") {
    const cached = getLatestLiveFrame("screen", { maxAgeMs: FRESH_STREAM_MAX_AGE_MS });
    if (cached && cached.base64 && !cached.isBlankOrBlack) {
      streamShot = { ok: true, base64: cached.base64, isBlankOrBlack: false, source: "stream" };
    }
  }
  const shot = await captureWithMaskFallback({ nodes: rawNodes, streamShot, captureScreenFn: captureScreenBase64, quality: 50, maxWidth: 540 });
  return {
    shot,
    rawNodes,
    geometry: normalizeGeometry({ ...geometry, imgWidth: shot?.width || geometry.imgWidth, imgHeight: shot?.height || geometry.imgHeight }),
  };
};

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
  if (isLoopRunning) return { ok: false, status: "busy", stepsTaken: 0, summary: "A visual task is already running." };

  const checkAcc = deps.isAccessibilityEnabled || isAccessibilityEnabled;
  const observe = deps.observe || defaultObserve;
  const reqStep = deps.requestStep || requestVisualStep;
  const showPtr = deps.animatePointer || animatePointer;
  const drawShapes = deps.showAnnotations || showAnnotations;
  const clearAll = deps.clearAnnotations || clearAnnotations;
  const waitMs = deps.delay || nativeDelay;
  const rawNarrate = callbacks.onNarrate || (() => {});
  const narrate = (msg) => { const s = sanitizeSpokenNarration(msg); if (s) rawNarrate(s); };

  const execHooks = deps.execHooks || {
    clickNodeById, clickNearestClickable, tapAtWithResult, tapAt, longPressAt,
    batchTapSequence, dragFromTo, swipe, typeText, typeTextWithClipboardFallback,
    performImeAction, performScroll, globalAction, launchAppByPackage, delay: waitMs,
  };
  const runUnified = deps.executeAction || ((step, targets) => executeUnifiedVisualAction(step, targets, execHooks));

  if (!(await checkAcc())) {
    const msg = "Screen control ke liye FlowOS Accessibility permission on karein.";
    narrate(msg);
    return { ok: false, status: "error", stepsTaken: 0, summary: msg };
  }

  isLoopRunning = true;
  const releaseBusy = beginVisualTaskBusy();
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
  let pendingFailFeedback = null;
  let retriesUsed = 0;
  let stepsTaken = 0;

  try {
    narrate(language === "en" ? "Checking screen now." : "Dekh raha hoon.");
    const stepCap = Math.max(1, Number(maxSteps) || DEFAULT_MAX_STEPS);

    for (let i = 0; i < stepCap; i += 1) {
      if (aborted) return { ok: false, status: touchOverride ? "user_override" : "aborted", stepsTaken, summary: touchOverride ? "Paused — you touched the screen." : "Stopped by user.", narratedInLoop: true };

      let { shot, rawNodes, geometry } = await observe();
      const geo = normalizeGeometry(geometry || (deps.getScreenPx ? deps.getScreenPx() : getFallbackGeometry()));
      if (shot?.isBlankOrBlack) {
        await waitMs(480);
        ({ shot, rawNodes, geometry } = await observe());
      }
      if (!shot?.ok || !shot?.base64) {
        if (shot?.isBlankOrBlack || isColorOsContentMasked(rawNodes)) {
          const msg = "Is app par screen privacy active hai, capture nahi ho pa raha.";
          narrate(msg);
          return { ok: false, status: "blocked", stepsTaken, summary: msg, narratedInLoop: true };
        }
        return { ok: false, status: "error", stepsTaken, summary: "Screenshot nahi le paya.", narratedInLoop: false };
      }

      const beforeHash = computeScreenHash(shot.base64);
      const tree = compressUiTree(rawNodes, { screenWidthPx: geo.screenWidth, screenHeightPx: geo.screenHeight, maxNodes: 90 });
      const safety = checkSensitiveScreen({ foregroundPackage: tree.foregroundPackage, nodes: tree.nodes, isBlankOrBlack: Boolean(shot.isBlankOrBlack) });
      if (safety.blocked) {
        narrate(safety.userMessage);
        return { ok: false, status: "blocked", stepsTaken, summary: safety.userMessage, narratedInLoop: true };
      }

      const safeTree = compressUiTree(redactSensitiveNodes(tree.nodes), { screenWidthPx: geo.screenWidth, screenHeightPx: geo.screenHeight, maxNodes: 90 });
      const step = await reqStep({
        goal: cleanGoal,
        imageBase64: shot.base64,
        uiTreeText: safeTree.compactText,
        foregroundPackage: tree.foregroundPackage,
        history: history.slice(-4),
        lastActionFailed: pendingFailFeedback,
        geometry: { screenWidth: geo.screenWidth, screenHeight: geo.screenHeight, imgWidth: geo.imgWidth, imgHeight: geo.imgHeight },
        stepIndex: i,
        maxSteps: stepCap,
        language,
      });
      pendingFailFeedback = null;

      if (aborted) return { ok: false, status: touchOverride ? "user_override" : "aborted", stepsTaken, summary: touchOverride ? "Paused — you touched the screen." : "Stopped by user.", narratedInLoop: true };
      if (!step?.ok) {
        const msg = step?.offline ? "Is task ke liye internet aur Cloud mode chahiye." : (step?.reason || "Vision step failed.");
        narrate(msg);
        return { ok: false, status: "error", stepsTaken, summary: msg, narratedInLoop: true };
      }

      if (step.action === "done" || step.done === true) {
        const msg = step.summary || step.narration || "Ho gaya!";
        narrate(msg);
        return { ok: true, status: "done", stepsTaken, summary: msg, narratedInLoop: true };
      }
      if (step.action === "fail") {
        const msg = step.failReason || step.narration || "Ye task complete nahi ho paya.";
        narrate(msg);
        return { ok: false, status: "error", stepsTaken, summary: msg, narratedInLoop: true };
      }

      const targets = resolveStepTargets(step, tree.nodeMap, geo);
      const targetPoint = targets.primary;
      if ((step.action === "tap_mark" || step.action === "tap_node" || step.action === "tap_xy") &&
        isOverlaySelfTap({
          y1000: targetPoint ? Math.round((targetPoint.y / geo.screenHeight) * 1000) : step.y,
          label: targetPoint?.node?.text || targetPoint?.node?.contentDescription || "",
          targetPackage: targetPoint?.node?.packageName || "",
          goal: cleanGoal,
          screenActive: getActiveSource() === "screen",
        })
      ) {
        pendingFailFeedback = buildFailureFeedback({
          prevAction: step.action, tappedPoint: targetPoint, geometry: geo,
          customNote: "Tapped FlowOS overlay pill — NEVER tap top status/Stop pill. Pick an element lower on the app UI.",
        });
        retriesUsed += 1;
        if (retriesUsed > MAX_SELF_CORRECTIONS) {
          return { ok: false, status: "blocked", stepsTaken, summary: "Overlay protection blocked tap.", narratedInLoop: true };
        }
        continue;
      }

      const confirmGate = requiresActionConfirmation(step, targetPoint?.node || null, { goal: cleanGoal, autoSendExplicitMessage });
      if (confirmGate.needsConfirm) {
        const hasInteractive = typeof callbacks.confirmAction === "function";
        if (!hasInteractive) narrate(confirmGate.spokenPrompt);
        const approved = hasInteractive ? Boolean(await callbacks.confirmAction({ step, reason: confirmGate.reason, prompt: confirmGate.spokenPrompt })) : false;
        if (!approved || aborted) return { ok: false, status: "aborted", stepsTaken, summary: "Action cancelled before confirmation.", narratedInLoop: true };
      }

      if (targetPoint && /^(tap|long_press|type_text)/.test(step.action)) {
        try {
          showPtr(geo.screenWidth * 0.5, geo.screenHeight * 0.85, targetPoint.x, targetPoint.y, { durationMs: 200, showTapRipple: true, normalized: false }).catch(() => {});
          drawShapes([{ type: "circle", x: targetPoint.x, y: targetPoint.y, radius: 40, normalized: false, ttlMs: 850 }]).catch(() => {});
        } catch { /* non-blocking overlay */ }
        await waitMs(180);
      }

      if (aborted) return { ok: false, status: touchOverride ? "user_override" : "aborted", stepsTaken, summary: touchOverride ? "Paused — you touched the screen." : "Stopped by user.", narratedInLoop: true };

      stepsTaken += 1;
      await runUnified(step, targets);
      await waitMs(SETTLE_WAIT_MS);

      // Post-action transition check + local nudge / self-correction retry!
      const canVerify = !["wait", "multi_tap"].includes(step.action);
      if (canVerify && !aborted) {
        const afterObs = await observe();
        const afterTree = compressUiTree(afterObs.rawNodes, { screenWidthPx: geo.screenWidth, screenHeightPx: geo.screenHeight, maxNodes: 90 });
        const afterHash = computeScreenHash(afterObs.shot?.base64 || "");
        let trans = evaluateTransition({ beforeSig: tree.screenSignature, beforeHash, afterSig: afterTree.screenSignature, afterHash });

        // Local nudge on unlabelled tap_xy miss before burning another LLM roundtrip
        if (!trans.changed && step.action === "tap_xy" && targetPoint && retriesUsed < MAX_SELF_CORRECTIONS) {
          for (const np of computeNudgePoints(targetPoint, geo).slice(0, 2)) {
            await runUnified({ action: "tap_xy" }, { ...targets, primary: { ...np, source: "nudge", node: null } });
            await waitMs(400);
            const nudgeObs = await observe();
            const nTree = compressUiTree(nudgeObs.rawNodes, { screenWidthPx: geo.screenWidth, screenHeightPx: geo.screenHeight, maxNodes: 90 });
            const nHash = computeScreenHash(nudgeObs.shot?.base64 || "");
            trans = evaluateTransition({ beforeSig: tree.screenSignature, beforeHash, afterSig: nTree.screenSignature, afterHash: nHash });
            if (trans.changed) break;
          }
        }

        if (!trans.changed) {
          retriesUsed += 1;
          pendingFailFeedback = buildFailureFeedback({ prevAction: step.action, tappedPoint: targetPoint, targetNode: targetPoint?.node, geometry: geo, screenUnchanged: true });
          history.push({ action: step.action, nodeId: step.markId ?? step.nodeId ?? null, note: "FAILED (screen unchanged)" });
          if (retriesUsed > MAX_SELF_CORRECTIONS + 1) {
            const msg = "Tap ka asar nahi hua, isliye main ruk gaya.";
            narrate(msg);
            return { ok: false, status: "stuck", stepsTaken, summary: msg, narratedInLoop: true };
          }
          continue;
        }
        retriesUsed = 0;
      }

      const loopCheck = loopBreaker.recordAndCheck({
        action: step.action,
        targetKey: `${step.markId ?? step.nodeId ?? ""}:${step.x ?? ""}:${step.y ?? ""}`,
        pkg: tree.foregroundPackage,
        screenSig: tree.screenSignature,
        narration: step.narration || "",
      });
      if (loopCheck.loopDetected) {
        const msg = "Ek hi step repeat ho raha tha, isliye main ruk gaya.";
        narrate(msg);
        return { ok: false, status: "loop_stopped", stepsTaken, summary: msg, narratedInLoop: true };
      }
      history.push({ action: step.action, nodeId: step.markId ?? step.nodeId ?? null, narration: step.narration || "" });
    }

    const msg = "Steps complete ho gaye, task check kar lein.";
    narrate(msg);
    return { ok: false, status: "max_steps", stepsTaken, summary: msg, narratedInLoop: true };
  } finally {
    isLoopRunning = false;
    releaseBusy();
    unregisterMutex?.();
    if (abortSignal?.removeEventListener) abortSignal.removeEventListener("abort", onAbort);
    try { unsubPanic?.(); } catch { /* safe ignore */ }
    try { unsubStop?.(); } catch { /* safe ignore */ }
    try { unsubTouch?.(); } catch { /* safe ignore */ }
    try { clearAll(); } catch { /* safe ignore */ }
  }
};

export const isVisualTaskRunning = () => isLoopRunning;