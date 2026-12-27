import { memo, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { CameraView } from "expo-camera";
import { Camera } from "lucide-react-native";

import { registerCameraCaptureHandler } from "../../../services/camera/cameraActionBridge";
import { setLiveFrame } from "../../../services/ai/liveFrameCache";

const BLANK_BYTES_THRESHOLD = 2500;
const CAPTURE_QUALITY = 0.45;

const parseSize = (s) => {
  const m = /^(\d+)x(\d+)$/.exec(String(s || "").trim());
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const longEdge = Math.max(w, h);
  const shortEdge = Math.min(w, h);
  const ratio = longEdge / shortEdge;
  return { label: `${w}x${h}`, w, h, longEdge, shortEdge, ratio };
};

const pickCompactPictureSize = (sizes = []) => {
  const parsed = sizes.map(parseSize).filter(Boolean);
  if (!parsed.length) return undefined;
  // Prefer compact 4:3 or 16:9 sizes with long edge in 640..1280px so Vision uploads stay small & fast.
  const isStandardRatio = (p) => Math.abs(p.ratio - 4 / 3) < 0.08 || Math.abs(p.ratio - 16 / 9) < 0.08;
  const preferred = parsed
    .filter((p) => p.longEdge >= 640 && p.longEdge <= 1280 && isStandardRatio(p))
    .sort((a, b) => a.longEdge - b.longEdge);
  if (preferred.length) return preferred[0].label;

  const anyInRange = parsed
    .filter((p) => p.longEdge >= 640 && p.longEdge <= 1280)
    .sort((a, b) => a.longEdge - b.longEdge);
  if (anyInRange.length) return anyInRange[0].label;

  const smallestAbove = parsed.filter((p) => p.longEdge >= 480).sort((a, b) => a.longEdge - b.longEdge);
  return (smallestAbove[0] || parsed.sort((a, b) => b.longEdge - a.longEdge)[0])?.label;
};

/**
 * Isolated memoized GPU CameraView (30-60fps native preview, zero 1fps base64 spam).
 * Captures compact JPEG snapshots on demand via registerCameraCaptureHandler when Vision Q&A runs.
 * Keeps mirror={false} so captured front-camera frames stay un-mirrored for upright text/OCR.
 */
const LiveCameraCanvas = memo(function LiveCameraCanvas({ facing = "back", camError = "", onMountError }) {
  const cameraRef = useRef(null);
  const readyRef = useRef(false);
  const capturingRef = useRef(false);
  const facingRef = useRef(facing);
  const sizedForFacingRef = useRef("");
  const [pictureSize, setPictureSize] = useState(undefined);
  const [localError, setLocalError] = useState("");
  facingRef.current = facing;

  useEffect(() => {
    setLocalError("");
    sizedForFacingRef.current = "";
    readyRef.current = false;
  }, [facing]);

  const handleCameraReady = useCallback(async () => {
    readyRef.current = true;
    const activeFacing = facingRef.current;
    if (sizedForFacingRef.current === activeFacing) return;
    sizedForFacingRef.current = activeFacing;
    try {
      const sizes = await cameraRef.current?.getAvailablePictureSizesAsync?.();
      const picked = pickCompactPictureSize(sizes);
      if (picked) {
        setPictureSize(picked);
        console.log(`[camera] ready mode=expo_camera facing=${activeFacing} pictureSize=${picked} choices=${sizes?.length || 0}`);
      } else {
        console.log(`[camera] ready mode=expo_camera facing=${activeFacing} pictureSize=default`);
      }
    } catch (err) {
      console.log(`[camera] ready mode=expo_camera facing=${activeFacing} size_lookup_skip=${err?.message || "err"}`);
    }
  }, []);

  const handleMountError = useCallback((event) => {
    const msg = event?.nativeEvent?.message || "Camera preview failed to start";
    readyRef.current = false;
    setLocalError(msg);
    console.warn(`[camera] mount_error facing=${facingRef.current} reason=${msg}`);
    onMountError?.(msg);
  }, [onMountError]);

  useEffect(() => {
    return registerCameraCaptureHandler(async (opts = {}) => {
      if (!cameraRef.current || !readyRef.current) {
        return { ok: false, reason: "camera_not_ready" };
      }
      if (capturingRef.current) {
        return { ok: false, reason: "camera_capture_busy" };
      }
      capturingRef.current = true;
      const t0 = Date.now();
      const lens = facingRef.current;
      try {
        // NOTE: Do NOT set skipProcessing:true (expo-camera discards `quality` and breaks orientation when enabled).
        const pic = await cameraRef.current.takePictureAsync({
          base64: true,
          quality: typeof opts.quality === "number" ? opts.quality : CAPTURE_QUALITY,
          shutterSound: false,
        });
        const captureMs = Date.now() - t0;
        const base64 = pic?.base64 || "";
        if (!base64) {
          console.warn(`[camera] capture_failed facing=${lens} capture_ms=${captureMs} reason=empty_base64`);
          return { ok: false, reason: "empty_camera_frame" };
        }
        const bytes = Math.round((base64.length * 3) / 4);
        const width = Number(pic?.width) || 0;
        const height = Number(pic?.height) || 0;
        const isBlankOrBlack = bytes > 0 && bytes < BLANK_BYTES_THRESHOLD;
        setLiveFrame({ source: "camera", base64, width, height, facing: lens, mode: `camera_${lens}` });
        console.log(`[camera] capture_ms=${captureMs} frame_bytes=${bytes} size=${width}x${height} facing=${lens} isBlankOrBlack=${isBlankOrBlack}`);
        return {
          ok: !isBlankOrBlack,
          reason: isBlankOrBlack ? "blank_or_drm_screen" : undefined,
          base64,
          width,
          height,
          source: "camera",
          facing: lens,
          frameBytes: bytes,
          frameAgeMs: 0,
          isBlankOrBlack,
          captureMs,
        };
      } catch (err) {
        const msg = err?.message || "camera_capture_error";
        console.warn(`[camera] capture_failed facing=${lens} capture_ms=${Date.now() - t0} reason=${msg}`);
        return { ok: false, reason: msg };
      } finally {
        capturingRef.current = false;
      }
    });
  }, []);

  const errMsg = camError || localError;
  if (!CameraView || errMsg) {
    return (
      <LinearGradient colors={["#071826", "#0b2436", "#040d15"]} style={[StyleSheet.absoluteFill, styles.fallbackWrap]}>
        <View style={styles.fallbackCard}>
          <Camera size={22} color="#f87171" />
          <Text style={styles.fallbackTitle}>Camera unavailable</Text>
          <Text style={styles.fallbackSub}>{errMsg || "expo-camera is not available in this build"}</Text>
        </View>
      </LinearGradient>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing={facing === "front" ? "front" : "back"}
        mode="picture"
        flash="off"
        mirror={false}
        animateShutter={false}
        pictureSize={pictureSize}
        onCameraReady={handleCameraReady}
        onMountError={handleMountError}
      />
    </View>
  );
});

export default LiveCameraCanvas;

const styles = StyleSheet.create({
  fallbackWrap: { alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  fallbackCard: { alignItems: "center", gap: 8, paddingHorizontal: 22, paddingVertical: 18, borderRadius: 20, backgroundColor: "rgba(10,22,38,0.82)", borderWidth: 1, borderColor: "rgba(248,113,113,0.36)" },
  fallbackTitle: { color: "#fee2e2", fontSize: 15, fontWeight: "700" },
  fallbackSub: { color: "#cbd5e1", fontSize: 12, fontWeight: "500", textAlign: "center" },
});
