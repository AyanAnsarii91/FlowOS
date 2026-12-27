import { PermissionsAndroid, Platform } from "react-native";
import {
  addCameraFrameListener,
  startCameraStream,
  stopCameraStream,
} from "../../native/media/cameraStreamService";
import { canDrawOverlays, showStatusPill } from "../../native/ui/skydiveExtrasService";
import {
  cancelActiveTransfer,
  getPalmShareState,
  isPalmShareTransferActive,
  sendFileItem,
  startScanning,
} from "../core/palmShareController";
import { resolveSmartGrab } from "./palmShareGrabber";
import { getPalmShareStoreSnapshot } from "../core/palmShareStore";
import {
  GESTURE_FRAME_INTERVAL_MS,
  GESTURE_HOLD_MS,
  classifyHandLandmarks,
  createGestureTransitionTracker,
} from "./gestureDetector";

const tracker = createGestureTransitionTracker({ holdMs: GESTURE_HOLD_MS });

let state = {
  active: false,
  testOnly: false,
  engineStatus: "idle", // "idle" | "loading" | "ready" | "unavailable"
  engineReason: "",
  cameraPermission: "unknown", // "granted" | "denied" | "blocked" | "unavailable" | "unknown"
  phase: "idle", // "idle" | "ready" | "grabbed"
  currentGesture: "none", // "none" | "open_palm" | "fist" | "release" | "unavailable"
  confidence: 0,
  overlayHint: "",
  grabbedItem: null,
  needsPicker: false,
  previewFrameBase64: "",
  lastEventTs: 0,
};

const listeners = new Set();
let frameUnsub = null;
let lastFrameSentAt = 0;
let webViewInjector = null;
let grabInFlight = false;

const emit = () => {
  const snap = getGestureState();
  listeners.forEach((cb) => {
    try { cb(snap); } catch { /* safe ignore */ }
  });
};

const patch = (next) => {
  state = { ...state, ...next };
  emit();
};

export const getGestureState = () => ({ ...state });
export const getGestureOverlayHint = () => (state.active ? state.overlayHint || "" : "");

export const subscribeGestureState = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const registerGestureWebViewInjector = (fn) => {
  webViewInjector = typeof fn === "function" ? fn : null;
  return () => {
    if (webViewInjector === fn) webViewInjector = null;
  };
};

export const checkGestureCameraPermission = async () => {
  if (Platform.OS !== "android") {
    patch({ cameraPermission: "unavailable" });
    return "unavailable";
  }
  try {
    const ok = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
    const next = ok ? "granted" : (state.cameraPermission === "blocked" ? "blocked" : "denied");
    patch({ cameraPermission: next });
    return next;
  } catch {
    patch({ cameraPermission: "unknown" });
    return "unknown";
  }
};

export const requestGestureCameraPermission = async () => {
  if (Platform.OS !== "android") return checkGestureCameraPermission();
  try {
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    const next =
      res === PermissionsAndroid.RESULTS.GRANTED
        ? "granted"
        : res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
          ? "blocked"
          : "denied";
    patch({ cameraPermission: next });
    return next;
  } catch {
    patch({ cameraPermission: "denied" });
    return "denied";
  }
};

const showHintPill = async (text) => {
  patch({ overlayHint: text });
  if (!text) return;
  try {
    const allowed = await canDrawOverlays();
    if (Boolean(allowed?.granted ?? allowed)) {
      await showStatusPill(text);
    }
  } catch { /* safe ignore */ }
};

export const clearGrabbedItem = () => {
  tracker.disarmFist();
  patch({ grabbedItem: null, phase: "idle", needsPicker: false, overlayHint: "" });
};

export const setGestureEngineStatus = (engineStatus, engineReason = "") => {
  if (engineStatus === "unavailable") {
    patch({
      engineStatus: "unavailable",
      engineReason,
      currentGesture: "unavailable",
      confidence: 0,
      overlayHint: "",
    });
    return;
  }
  patch({ engineStatus, engineReason });
};

const executeGestureAction = async (transition) => {
  if (state.testOnly) return;
  const transferActive = isPalmShareTransferActive();

  if (transition.event === "grab") {
    if (transferActive) {
      await showHintPill("✊ Canceling transfer…");
      await cancelActiveTransfer();
      clearGrabbedItem();
      return;
    }
    if (grabInFlight || state.grabbedItem) return;
    grabInFlight = true;
    try {
      const { settings } = getPalmShareStoreSnapshot();
      const grab = await resolveSmartGrab({ autoGrabMode: settings.autoGrabMode || "smart" });
      if (grab?.ok && grab?.item) {
        patch({
          phase: "grabbed",
          grabbedItem: grab.item,
          needsPicker: false,
        });
        await showHintPill("✊ Grabbed — open palm to send");
      } else if (grab?.needsPicker) {
        patch({ phase: "ready", needsPicker: true });
        await showHintPill("✋ Pick a file to send");
      } else {
        patch({ phase: "idle", overlayHint: "" });
      }
    } finally {
      grabInFlight = false;
    }
    return;
  }

  if (transition.event === "ready" && !transferActive && !state.grabbedItem) {
    patch({ phase: "ready" });
    await showHintPill("✋ Ready — fist to grab");
    return;
  }

  if (transition.event === "release") {
    const item = state.grabbedItem;
    if (!item || transferActive) return;
    const psState = getPalmShareState();
    if (psState?.connectedPeer?.endpointId) {
      await showHintPill(`✋ Sending ${item.fileName}`);
      const res = await sendFileItem(item);
      if (res?.ok) {
        patch({ grabbedItem: null, phase: "idle", needsPicker: false, overlayHint: "" });
      }
    } else {
      await showHintPill("✋ Scanning for nearby peer…");
      await startScanning();
    }
  }
};

export const handleGestureDetectionMessage = async (msg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "ready") {
    setGestureEngineStatus("ready", "");
    return;
  }
  if (msg.type === "unavailable") {
    setGestureEngineStatus("unavailable", msg.reason || "mediapipe_load_failed");
    return;
  }
  if (msg.type !== "landmarks") return;
  const ts = Number(msg.ts) || Date.now();
  const { gesture, confidence } = classifyHandLandmarks(msg.landmarks);
  patch({ currentGesture: gesture, confidence, lastEventTs: ts });
  const transition = tracker.update(gesture, confidence, msg.landmarks, ts);
  if (!transition) return;
  if (transition.gesture === "release") {
    patch({ currentGesture: "release", confidence: transition.confidence, lastEventTs: ts });
  }
  await executeGestureAction(transition);
};

export const handleGestureFrame = (frame) => {
  if (!state.active || !frame?.base64) return;
  const now = Date.now();
  if (now - lastFrameSentAt < GESTURE_FRAME_INTERVAL_MS) return;
  lastFrameSentAt = now;
  if (state.testOnly) {
    patch({ previewFrameBase64: frame.base64 });
  }
  if (state.engineStatus === "ready" && webViewInjector) {
    try { webViewInjector(frame.base64, frame.ts || now); } catch { /* safe ignore */ }
  }
};

export const startGestureMode = async ({ testOnly = false } = {}) => {
  const perm = await requestGestureCameraPermission();
  if (perm !== "granted") {
    patch({
      active: false,
      testOnly: false,
      engineStatus: "unavailable",
      engineReason: perm === "blocked" ? "camera_permission_blocked" : "camera_permission_denied",
      currentGesture: "unavailable",
      overlayHint: "",
    });
    return { ok: false, reason: "camera_permission_denied" };
  }
  tracker.reset();
  lastFrameSentAt = 0;
  patch({
    active: true,
    testOnly: Boolean(testOnly),
    engineStatus: state.engineStatus === "ready" ? "ready" : "loading",
    engineReason: "",
    currentGesture: "none",
    confidence: 0,
    phase: "idle",
    needsPicker: false,
    previewFrameBase64: "",
  });
  if (frameUnsub) {
    try { frameUnsub(); } catch { /* safe ignore */ }
    frameUnsub = null;
  }
  frameUnsub = addCameraFrameListener(handleGestureFrame);
  const camRes = await startCameraStream({
    facing: "front",
    intervalMs: GESTURE_FRAME_INTERVAL_MS,
    quality: 45,
    maxWidth: 320,
  });
  if (!camRes?.ok) {
    await stopGestureMode();
    const reason = camRes?.reason === "native_unavailable" ? "camera_stream_unavailable" : (camRes?.reason || "camera_start_failed");
    patch({ engineStatus: "unavailable", engineReason: reason, currentGesture: "unavailable" });
    return { ok: false, reason };
  }
  return { ok: true };
};

export const stopGestureMode = async () => {
  if (frameUnsub) {
    try { frameUnsub(); } catch { /* safe ignore */ }
    frameUnsub = null;
  }
  tracker.reset();
  await stopCameraStream();
  patch({
    active: false,
    testOnly: false,
    phase: "idle",
    currentGesture: "none",
    confidence: 0,
    overlayHint: "",
    grabbedItem: null,
    needsPicker: false,
    previewFrameBase64: "",
  });
  return { ok: true };
};
