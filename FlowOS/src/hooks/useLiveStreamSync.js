import { useCallback, useEffect, useRef, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import * as Haptics from "expo-haptics";

import { setHudStatus } from "../services/hudBridge";
import { clearLiveFrame, setLiveFrame } from "../services/ai/liveFrameCache";
import {
  addScreenFrameListener,
  addScreenStreamStateListener,
} from "../services/native/media/screenStreamService";
import {
  getScreenShareState,
  startScreenShare,
  stopScreenShare,
} from "../services/native/media/screenShareService";
import {
  addCameraFrameListener,
  addCameraStreamStateListener,
  isStreaming as isCameraStreaming,
  startCameraStream,
  stopCameraStream,
  switchCamera,
} from "../services/native/media/cameraStreamService";

const SCREEN_OPTS = { intervalMs: 1000, quality: 45, maxWidth: 640 };
const CAMERA_OPTS = { intervalMs: 1000, quality: 42, maxWidth: 540 };

/**
 * Single source of truth for live Camera / Screen Share streams.
 * Keeps frame ingestion decoupled inside liveFrameCache (zero full-screen base64 state churn).
 */
export function useLiveStreamSync() {
  const [screenActive, setScreenActive] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [facing, setFacing] = useState("back");
  const facingRef = useRef("back");
  const activeRef = useRef({ screenActive: false, camActive: false });
  facingRef.current = facing;
  activeRef.current = { screenActive, camActive };

  useEffect(() => {
    let mounted = true;
    getScreenShareState().then((s) => {
      if (mounted) setScreenActive(Boolean(s?.active));
    }).catch(() => {});
    isCameraStreaming().then((s) => {
      if (!mounted) return;
      setCamActive(Boolean(s?.streaming));
      if (s?.facing) setFacing(s.facing);
    }).catch(() => {});

    const unsubScreen = addScreenStreamStateListener((e) => {
      const active = Boolean(e?.active);
      setScreenActive((prev) => (prev === active ? prev : active));
      if (!active) clearLiveFrame("screen");
    });
    const unsubScreenFrame = addScreenFrameListener((e) => {
      if (e?.base64) {
        setLiveFrame({ source: "screen", base64: e.base64, width: e.width, height: e.height });
      }
    });
    const unsubCam = addCameraStreamStateListener((e) => {
      const active = Boolean(e?.active);
      setCamActive((prev) => (prev === active ? prev : active));
      if (e?.facing) setFacing((prev) => (prev === e.facing ? prev : e.facing));
      if (!active) clearLiveFrame("camera");
    });
    const unsubCamFrame = addCameraFrameListener((e) => {
      if (e?.base64) {
        setLiveFrame({ source: "camera", base64: e.base64, width: e.width, height: e.height, facing: e.facing });
      }
    });

    return () => {
      mounted = false;
      unsubScreen?.();
      unsubScreenFrame?.();
      unsubCam?.();
      unsubCamFrame?.();
      clearLiveFrame();
    };
  }, []);

  const toggleScreen = useCallback(async () => {
    Haptics.selectionAsync();
    if (activeRef.current.screenActive) {
      await stopScreenShare();
      clearLiveFrame("screen");
      setScreenActive(false);
      setHudStatus("Stream stopped", "idle", 1800);
      return;
    }
    const res = await startScreenShare(SCREEN_OPTS);
    if (res?.ok) {
      setScreenActive(true);
    } else {
      setHudStatus("Screen share unavailable", "idle", 2200);
    }
  }, []);

  const toggleCamera = useCallback(async () => {
    Haptics.selectionAsync();
    if (activeRef.current.camActive) {
      await stopCameraStream();
      clearLiveFrame("camera");
      setCamActive(false);
      setHudStatus("Stream stopped", "idle", 1800);
      return;
    }
    const opts = { ...CAMERA_OPTS, facing: facingRef.current };
    let res = await startCameraStream(opts);
    if (!res?.ok && res?.needsPermission === "CAMERA" && Platform.OS === "android") {
      try {
        const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
        if (status === PermissionsAndroid.RESULTS.GRANTED) {
          res = await startCameraStream(opts);
        } else {
          setHudStatus("Camera permission denied", "idle", 2600);
          return;
        }
      } catch {
        setHudStatus("Camera permission denied", "idle", 2600);
        return;
      }
    }
    if (res?.ok) {
      setCamActive(true);
    } else {
      const msg = res?.reason === "native_unavailable" ? "Rebuild dev APK for camera" : res?.reason || "Camera unavailable";
      setHudStatus(msg, "idle", 2600);
    }
  }, []);

  const flipCamera = useCallback(async () => {
    Haptics.selectionAsync();
    const next = facingRef.current === "back" ? "front" : "back";
    const res = await switchCamera(next);
    if (res?.ok) setFacing(next);
  }, []);

  const stopAll = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const { screenActive: scr, camActive: cam } = activeRef.current;
    if (scr) await stopScreenShare();
    if (cam) await stopCameraStream();
    clearLiveFrame();
    setScreenActive(false);
    setCamActive(false);
    setHudStatus("Stream stopped", "idle", 1600);
  }, []);

  return {
    screenActive,
    camActive,
    isLive: screenActive || camActive,
    facing,
    toggleScreen,
    toggleCamera,
    flipCamera,
    stopAll,
  };
}
