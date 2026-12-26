import { Platform } from "react-native";
import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";

let CachedPreviewView = null;
try {
  if (Platform.OS === "android") {
    CachedPreviewView = requireNativeViewManager("FlowCameraPreview");
  }
} catch {
  CachedPreviewView = null;
}

const CameraStreamNative = Platform.OS === "android" ? requireOptionalNativeModule("FlowCameraStream") : null;
const ScreenStreamNative = Platform.OS === "android" ? requireOptionalNativeModule("FlowScreenStream") : null;

/** Native 30-60fps GPU Camera2 TextureView (null on older APKs without rebuild). */
export const FlowCameraPreviewNativeView = CachedPreviewView;
export const hasNativeCameraPreview = Boolean(CachedPreviewView);

export const pauseCameraStream = async () => {
  if (!CameraStreamNative?.pauseStream) return { ok: false, reason: "native_unavailable" };
  try { return await CameraStreamNative.pauseStream(); } catch { return { ok: false }; }
};

export const resumeCameraStream = async () => {
  if (!CameraStreamNative?.resumeStream) return { ok: false, reason: "native_unavailable" };
  try { return await CameraStreamNative.resumeStream(); } catch { return { ok: false }; }
};

export const captureCameraSnapshot = async (maxWidth = 640, quality = 50) => {
  if (!CameraStreamNative?.captureSnapshotBase64) return { ok: false, reason: "native_unavailable" };
  try { return await CameraStreamNative.captureSnapshotBase64(Number(maxWidth), Number(quality)); } catch { return { ok: false }; }
};

export const pauseScreenStream = async () => {
  if (!ScreenStreamNative?.pauseScreenStream) return { ok: false, reason: "native_unavailable" };
  try { return await ScreenStreamNative.pauseScreenStream(); } catch { return { ok: false }; }
};

export const resumeScreenStream = async () => {
  if (!ScreenStreamNative?.resumeScreenStream) return { ok: false, reason: "native_unavailable" };
  try { return await ScreenStreamNative.resumeScreenStream(); } catch { return { ok: false }; }
};
