/**
 * Tiny decoupled bridge so actionExecutor & visionClient can trigger live camera
 * actions and on-demand CameraView snapshots without importing React or useSessionStore.
 */
let registeredActionHandler = null;
let registeredCaptureHandler = null;

export const registerCameraActionHandler = (handler) => {
  registeredActionHandler = typeof handler === "function" ? handler : null;
  return () => {
    if (registeredActionHandler === handler) registeredActionHandler = null;
  };
};

export const runCameraAction = async (params = {}) => {
  if (!registeredActionHandler) {
    return { ok: false, reason: "camera_ui_not_mounted" };
  }
  return await registeredActionHandler(params);
};

export const registerCameraCaptureHandler = (handler) => {
  registeredCaptureHandler = typeof handler === "function" ? handler : null;
  return () => {
    if (registeredCaptureHandler === handler) registeredCaptureHandler = null;
  };
};

export const captureCameraFrame = async (options = {}) => {
  if (!registeredCaptureHandler) {
    return { ok: false, reason: "camera_not_mounted" };
  }
  return await registeredCaptureHandler(options);
};
