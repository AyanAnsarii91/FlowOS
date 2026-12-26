import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const SensorsNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowSensors") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[Sensors] error:", err?.message || String(err));
    return fallback;
  }
};

/** Starts watching accelerometer (face-down, shake) and proximity sensors. */
export const startSensorWatch = () =>
  SensorsNative?.startSensorWatch
    ? safeCall(() => SensorsNative.startSensorWatch(), { ok: false })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Stops watching hardware sensors. */
export const stopSensorWatch = () =>
  SensorsNative?.stopSensorWatch
    ? safeCall(() => SensorsNative.stopSensorWatch(), { ok: true })
    : Promise.resolve({ ok: true });

export const addFaceDownListener = (cb) =>
  SensorsNative?.addListener ? SensorsNative.addListener("onFaceDownChanged", cb) : null;

export const addProximityListener = (cb) =>
  SensorsNative?.addListener ? SensorsNative.addListener("onProximityChanged", cb) : null;

export const addShakeListener = (cb) =>
  SensorsNative?.addListener ? SensorsNative.addListener("onShake", cb) : null;
