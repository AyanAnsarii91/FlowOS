/**
 * PalmShare Phase-3 WebView MediaPipe Hand Landmarker + pure-JS 21-landmark classifier.
 * Zero new npm/Gradle deps — runs @mediapipe/tasks-vision WASM inside react-native-webview.
 */

export const MEDIAPIPE_BUNDLE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
export const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
export const MEDIAPIPE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

export const GESTURE_FRAME_INTERVAL_MS = 180; // ~5.5 fps max throttle
export const GESTURE_HOLD_MS = 250; // Debounce hold duration for grab/release

const dist2d = (a, b) => Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));

/**
 * Pure scale-invariant 21-landmark hand gesture classifier.
 * Returns { gesture: "open_palm" | "fist" | "none", confidence: number }.
 */
export const classifyHandLandmarks = (landmarks) => {
  if (!Array.isArray(landmarks) || landmarks.length < 21) {
    return { gesture: "none", confidence: 0 };
  }
  const wrist = landmarks[0];
  const palmHeight = dist2d(wrist, landmarks[9]); // wrist -> middle MCP
  const palmWidth = dist2d(landmarks[5], landmarks[17]); // index MCP -> pinky MCP
  if (!Number.isFinite(palmHeight) || palmHeight < 0.02) {
    return { gesture: "none", confidence: 0 };
  }

  // Finger extension check (tip clearly further from wrist than PIP joint)
  const fingerPairs = [
    [8, 6],   // index
    [12, 10], // middle
    [16, 14], // ring
    [20, 18], // pinky
  ];
  let extendedCount = 0;
  let curledCount = 0;
  for (const [tipIdx, pipIdx] of fingerPairs) {
    const tipDist = dist2d(wrist, landmarks[tipIdx]) / palmHeight;
    const pipDist = dist2d(wrist, landmarks[pipIdx]) / palmHeight;
    if (tipDist > pipDist * 1.12 && tipDist > 1.32) extendedCount++;
    else if (tipDist < pipDist * 1.04 || tipDist < 1.08) curledCount++;
  }

  // Thumb check relative to palm center (landmark 9) and pinky MCP (17)
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbToPinky = dist2d(thumbTip, landmarks[17]) / palmHeight;
  const ipToPinky = dist2d(thumbIp, landmarks[17]) / palmHeight;
  const thumbToIndexMcp = dist2d(thumbTip, landmarks[5]) / palmHeight;
  const thumbExtended = thumbToPinky > ipToPinky * 1.08 && thumbToIndexMcp > 0.55;
  const thumbWrapped = thumbToIndexMcp < 0.72 || thumbToPinky < 1.05;

  // Facing heuristic: broad palm width vs height suggests palm facing camera
  const facingRatio = palmWidth / palmHeight;
  const facingBonus = facingRatio >= 0.42 ? 0.15 : 0;

  if (extendedCount === 4 && thumbExtended) {
    const conf = Math.min(0.99, 0.78 + facingBonus + Math.min(0.06, (thumbToIndexMcp - 0.55) * 0.15));
    return { gesture: "open_palm", confidence: Number(conf.toFixed(2)) };
  }
  if (curledCount >= 4 && thumbWrapped) {
    const conf = Math.min(0.98, 0.8 + (facingRatio >= 0.35 ? 0.12 : 0));
    return { gesture: "fist", confidence: Number(conf.toFixed(2)) };
  }
  return { gesture: "none", confidence: 0.2 };
};

/**
 * Stateful debouncer:
 * - "fist" held >= holdMs emits gesture="fist", event="grab"
 * - "open_palm" held >= holdMs after a fist emits gesture="release", event="release"
 * - "open_palm" held >= holdMs while idle emits gesture="open_palm", event="ready"
 */
export const createGestureTransitionTracker = ({ holdMs = GESTURE_HOLD_MS } = {}) => {
  let candidate = "none";
  let candidateStartTs = 0;
  let lastStable = "none";
  let fistArmed = false;

  return {
    reset() {
      candidate = "none";
      candidateStartTs = 0;
      lastStable = "none";
      fistArmed = false;
    },
    disarmFist() {
      fistArmed = false;
    },
    update(rawGesture, confidence = 0, landmarks = null, ts = Date.now()) {
      const normalized = rawGesture === "open_palm" || rawGesture === "fist" ? rawGesture : "none";
      if (normalized !== candidate) {
        candidate = normalized;
        candidateStartTs = ts;
      }
      const heldMs = ts - candidateStartTs;
      if (normalized === "none") {
        if (heldMs >= holdMs && lastStable !== "none") {
          lastStable = "none";
          return { gesture: "none", rawGesture: normalized, event: "none", confidence, landmarks, ts, heldMs };
        }
        return null;
      }
      if (heldMs < holdMs) return null;
      if (normalized === lastStable) return null;

      lastStable = normalized;
      if (normalized === "fist") {
        fistArmed = true;
        return { gesture: "fist", rawGesture: normalized, event: "grab", confidence, landmarks, ts, heldMs };
      }
      if (fistArmed) {
        fistArmed = false;
        return { gesture: "release", rawGesture: normalized, event: "release", confidence, landmarks, ts, heldMs };
      }
      return { gesture: "open_palm", rawGesture: normalized, event: "ready", confidence, landmarks, ts, heldMs };
    },
  };
};

/**
 * Plain inline JS bootstrap for Android WebView (validated with Node vm.Script).
 */
export const buildGestureDetectorScript = () => `
(function () {
  var BUNDLE_URL = ${JSON.stringify(MEDIAPIPE_BUNDLE_URL)};
  var WASM_URL = ${JSON.stringify(MEDIAPIPE_WASM_URL)};
  var MODEL_URL = ${JSON.stringify(MEDIAPIPE_MODEL_URL)};
  var landmarker = null;
  var busy = false;
  var ready = false;
  var lastTs = 0;
  var canvas = document.createElement("canvas");
  var ctx = canvas.getContext("2d");

  function post(obj) {
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(obj));
      }
    } catch (_) {}
  }

  async function init() {
    try {
      var mod = await import(BUNDLE_URL);
      var FilesetResolver = mod.FilesetResolver;
      var HandLandmarker = mod.HandLandmarker;
      var vision = await FilesetResolver.forVisionTasks(WASM_URL);
      landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "IMAGE",
        numHands: 1
      });
      ready = true;
      post({ type: "ready", ts: Date.now() });
    } catch (err) {
      ready = false;
      post({ type: "unavailable", reason: (err && err.message) ? String(err.message).slice(0, 120) : "mediapipe_load_failed", ts: Date.now() });
    }
  }

  function decodeAndDetect(base64, ts) {
    if (!ready || !landmarker || busy || !base64) return;
    busy = true;
    var img = new Image();
    img.onload = function () {
      try {
        var maxW = 320;
        var scale = img.width > maxW ? maxW / img.width : 1;
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var res = landmarker.detect(canvas);
        var lm = (res && res.landmarks && res.landmarks.length > 0) ? res.landmarks[0] : null;
        var now = typeof ts === "number" ? ts : Date.now();
        if (now <= lastTs) now = lastTs + 1;
        lastTs = now;
        post({ type: "landmarks", landmarks: lm, ts: now });
      } catch (err) {
        post({ type: "error", reason: (err && err.message) ? String(err.message).slice(0, 100) : "detect_failed" });
      } finally {
        busy = false;
      }
    };
    img.onerror = function () {
      busy = false;
    };
    img.src = "data:image/jpeg;base64," + base64;
  }

  window.FlowGesture = {
    detect: decodeAndDetect,
    isReady: function () { return ready; },
    reinit: init
  };
  init();
})();
`;

/**
 * Minimal hidden HTML document hosting the MediaPipe Hand Landmarker.
 */
export const buildGestureDetectorHtml = () =>
  `<!DOCTYPE html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head><body style="margin:0;background:transparent;"><script>${buildGestureDetectorScript()}</script></body></html>`;
