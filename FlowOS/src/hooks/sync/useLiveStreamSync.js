import { useCallback, useEffect, useRef, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import * as Haptics from "expo-haptics";

import { setHudStatus } from "../../services/hudBridge";
import {
  clearLiveFrame,
  getLiveFrameMeta,
  setCameraState,
  setLiveFrame,
  setScreenShareActive,
} from "../../services/ai/liveFrameCache";
import { registerCameraActionHandler } from "../../services/camera/cameraActionBridge";
import { sendControlFrame } from "../../services/native/voice/voiceService";
import { createStepTimer } from "../../utils/stepTimer";
import {
  addScreenFrameListener,
  addScreenStreamStateListener,
} from "../../services/native/media/screenStreamService";
import {
  getScreenShareState,
  startScreenShare,
  stopScreenShare,
} from "../../services/native/media/screenShareService";
import { stopCameraStream } from "../../services/native/media/cameraStreamService";

const SCREEN_OPTS = { intervalMs: 1000, quality: 55, maxWidth: 640 };

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const pushVisionContext = (overrides = {}) => {
  const meta = getLiveFrameMeta();
  const screenActive = overrides.screenShareActive ?? meta.screenShareActive;
  const camActive = overrides.cameraActive ?? meta.cameraActive;
  const camFacing = overrides.cameraFacing ?? meta.cameraFacing;
  const activeSource = overrides.activeSource ?? (camActive ? "camera" : screenActive ? "screen" : "none");
  sendControlFrame({
    type: "context",
    screenShareActive: Boolean(screenActive),
    screenShareMode: screenActive ? (overrides.screenShareMode || meta.screenShareMode || "screen") : "none",
    cameraActive: Boolean(camActive),
    cameraFacing: camFacing || "back",
    activeSource,
    frameAgeMs: meta.frameAgeMs,
  }).catch(() => {});
};

const ensureCameraPermission = async () => {
  if (Platform.OS !== "android") return true;
  try {
    const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (already) return true;
    const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    return status === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
};

/**
 * Single source of truth for live Camera (expo-camera GPU CameraView + on-demand snapshot)
 * and Screen Share (FlowScreenStream). Never runs FlowCameraStreamModule alongside CameraView.
 */
export function useLiveStreamSync() {
  const [screenActive, setScreenActive] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [facing, setFacing] = useState("back");
  const [camError, setCamError] = useState("");
  const facingRef = useRef("back");
  const activeRef = useRef({ screenActive: false, camActive: false });
  facingRef.current = facing;
  activeRef.current = { screenActive, camActive };

  useEffect(() => {
    let mounted = true;
    // Defensive cleanup in case an older native FlowCameraStream session was left open.
    stopCameraStream().catch(() => {});

    getScreenShareState().then((s) => {
      if (!mounted) return;
      const active = Boolean(s?.active);
      setScreenActive(active);
      setScreenShareActive(active, "screen");
    }).catch(() => {});

    const unsubScreen = addScreenStreamStateListener((e) => {
      const active = Boolean(e?.active);
      setScreenActive((prev) => (prev === active ? prev : active));
      setScreenShareActive(active, "screen");
      if (!active) clearLiveFrame("screen");
      pushVisionContext({ screenShareActive: active, screenShareMode: active ? "screen" : "none" });
      console.log(`[mic] state=unchanged reason=screen_state_event screenActive=${active}`);
    });
    const unsubScreenFrame = addScreenFrameListener((e) => {
      if (e?.base64) {
        setLiveFrame({ source: "screen", base64: e.base64, width: e.width, height: e.height });
      }
    });

    return () => {
      mounted = false;
      unsubScreen?.();
      unsubScreenFrame?.();
      setCameraState(false);
      setScreenShareActive(false);
      clearLiveFrame();
    };
  }, []);

  const stopCameraInternal = useCallback(async (reason = "stop") => {
    const t = createStepTimer("camera:stop");
    setCameraState(false, facingRef.current);
    clearLiveFrame("camera");
    setCamActive(false);
    setCamError("");
    pushVisionContext({ cameraActive: false, cameraFacing: facingRef.current });
    console.log(`[camera] state=stopped mode=expo_camera facing=${facingRef.current} source=camera reason=${reason} ${t.mark().fmt}`);
  }, []);

  const stopScreenInternal = useCallback(async (reason = "stop") => {
    await stopScreenShare();
    setScreenShareActive(false);
    clearLiveFrame("screen");
    setScreenActive(false);
    pushVisionContext({ screenShareActive: false, screenShareMode: "none" });
    console.log(`[mic] state=kept_alive reason=${reason} screenActive=false`);
  }, []);

  const startCameraWithPermission = useCallback(async (targetFacing) => {
    const t = createStepTimer("camera:start");
    const lens = targetFacing === "front" ? "front" : "back";
    if (activeRef.current.screenActive) {
      await stopScreenInternal("handoff_to_camera");
      await delay(120);
    }
    const granted = await ensureCameraPermission();
    if (!granted) {
      setCamError("Camera permission denied. Allow Camera access in Settings.");
      setHudStatus("Camera permission denied", "listening", 2600);
      console.log(`[camera] state=denied mode=expo_camera facing=${lens} source=camera ${t.mark().fmt}`);
      return { ok: false, reason: "permission_denied" };
    }
    // Ensure FlowCameraStreamModule is stopped so CameraView has exclusive Camera2 access.
    await stopCameraStream().catch(() => {});
    setFacing(lens);
    setCamError("");
    setCameraState(true, lens);
    setCamActive(true);
    pushVisionContext({ cameraActive: true, cameraFacing: lens, activeSource: "camera" });
    console.log(`[camera] state=active mode=expo_camera facing=${lens} source=camera ${t.mark().fmt}`);
    return { ok: true, facing: lens };
  }, [stopScreenInternal]);

  const toggleScreen = useCallback(async () => {
    Haptics.selectionAsync();
    if (activeRef.current.screenActive) {
      await stopScreenInternal("screen_stopped");
      setHudStatus("FlowOS · Listening", "listening", 1200);
      return;
    }
    if (activeRef.current.camActive) {
      await stopCameraInternal("handoff_to_screen");
      await delay(150);
    }
    const res = await startScreenShare(SCREEN_OPTS);
    if (res?.ok) {
      setScreenShareActive(true, "screen");
      setScreenActive(true);
      pushVisionContext({ screenShareActive: true, screenShareMode: "screen", activeSource: "screen" });
      console.log("[mic] state=kept_alive reason=screen_started screenActive=true");
    } else {
      setHudStatus("Screen share unavailable", "listening", 2200);
    }
  }, [stopCameraInternal, stopScreenInternal]);

  const toggleCamera = useCallback(async () => {
    Haptics.selectionAsync();
    if (activeRef.current.camActive) {
      await stopCameraInternal("user_toggle_off");
      setHudStatus("FlowOS · Listening", "listening", 1200);
      return;
    }
    await startCameraWithPermission(facingRef.current);
  }, [startCameraWithPermission, stopCameraInternal]);

  const flipCamera = useCallback(async (explicitFacing = null) => {
    Haptics.selectionAsync();
    const next = explicitFacing === "front" || explicitFacing === "back"
      ? explicitFacing
      : (facingRef.current === "back" ? "front" : "back");
    if (!activeRef.current.camActive) {
      return await startCameraWithPermission(next);
    }
    // Smooth in-place CameraView lens flip (no unmount/remount churn).
    clearLiveFrame("camera");
    setFacing(next);
    setCameraState(true, next);
    pushVisionContext({ cameraActive: true, cameraFacing: next, activeSource: "camera" });
    console.log(`[camera] state=flipped mode=expo_camera facing=${next} source=camera`);
    return { ok: true, facing: next };
  }, [startCameraWithPermission]);

  const stopAll = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (activeRef.current.screenActive) await stopScreenInternal("stop_all_streams");
    if (activeRef.current.camActive) await stopCameraInternal("stop_all_streams");
    setCameraState(false);
    setScreenShareActive(false);
    clearLiveFrame();
    pushVisionContext({ screenShareActive: false, cameraActive: false, activeSource: "none" });
    setHudStatus("FlowOS · Listening", "listening", 1200);
  }, [stopCameraInternal, stopScreenInternal]);

  useEffect(() => {
    return registerCameraActionHandler(async ({ op, facing: reqFacing } = {}) => {
      const cleanOp = String(op || "").trim().toLowerCase();
      if (cleanOp === "stop" || cleanOp === "off" || cleanOp === "close") {
        await stopCameraInternal("voice_stop");
        return { ok: true, code: "CAMERA_STOPPED", context: {} };
      }
      if (cleanOp === "flip" || cleanOp === "switch") {
        const res = await flipCamera(reqFacing || null);
        return res?.ok
          ? { ok: true, code: "CAMERA_FLIPPED", context: { facing: res.facing } }
          : { ok: false, code: "CAMERA_FAILED", context: { reason: res?.reason || "unavailable" } };
      }
      if (cleanOp === "switch_to_screen") {
        if (!activeRef.current.screenActive) await toggleScreen();
        return { ok: true, code: "SCREEN_SHARE_STARTED", context: {} };
      }
      const target = reqFacing === "front" || reqFacing === "back" ? reqFacing : facingRef.current;
      const res = activeRef.current.camActive && facingRef.current !== target
        ? await flipCamera(target)
        : await startCameraWithPermission(target);
      return res?.ok
        ? { ok: true, code: activeRef.current.camActive ? "CAMERA_FLIPPED" : "CAMERA_STARTED", context: { facing: res.facing } }
        : { ok: false, code: "CAMERA_FAILED", context: { reason: res?.reason || "unavailable" } };
    });
  }, [flipCamera, startCameraWithPermission, stopCameraInternal, toggleScreen]);

  return {
    screenActive,
    camActive,
    isLive: screenActive || camActive,
    facing,
    camError,
    toggleScreen,
    toggleCamera,
    flipCamera,
    stopAll,
  };
}
