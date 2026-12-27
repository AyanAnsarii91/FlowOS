import { PermissionsAndroid, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeBluetoothSco =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowBluetoothSco")
    : null;

const ensureBluetoothConnectPermission = async () => {
  if (Platform.OS !== "android" || Platform.Version < 31) return true;
  try {
    const perm = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
    const already = await PermissionsAndroid.check(perm);
    if (already) return true;
    const result = await PermissionsAndroid.request(perm);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch (err) {
    console.warn("[BluetoothSco] permission error:", err?.message || String(err));
    return false;
  }
};

/**
 * Routes microphone input through connected Bluetooth headset/earbuds (Android dev build).
 * Requests BLUETOOTH_CONNECT at runtime on Android 12+ (API 31+).
 * Returns false gracefully on Expo Go, iOS, or when no BT headset is available.
 */
export const startBluetoothSco = async () => {
  if (!NativeBluetoothSco?.startBluetoothSco) return false;
  try {
    const granted = await ensureBluetoothConnectPermission();
    if (!granted) {
      console.warn("[BluetoothSco] BLUETOOTH_CONNECT permission denied; using phone mic.");
      return false;
    }
    return Boolean(await NativeBluetoothSco.startBluetoothSco());
  } catch (err) {
    console.warn("[BluetoothSco] start failed:", err?.message || String(err));
    return false;
  }
};

/**
 * Restores normal Android audio routing and clears communication device / SCO cleanly.
 */
export const stopBluetoothSco = async () => {
  if (!NativeBluetoothSco?.stopBluetoothSco) return;
  try {
    await NativeBluetoothSco.stopBluetoothSco();
  } catch (err) {
    console.warn("[BluetoothSco] stop failed:", err?.message || String(err));
  }
};

/** Accurate Android 12-14+ BT headset check (guarded for older dev builds). */
export const isBluetoothHeadsetConnected = async () => {
  if (!NativeBluetoothSco?.isBluetoothHeadsetConnected) return false;
  try {
    return Boolean(await NativeBluetoothSco.isBluetoothHeadsetConnected());
  } catch {
    return false;
  }
};

/** Detailed BT routing diagnostics (deviceName, commActive, scoOn, hasPermission). */
export const getBluetoothAudioStatus = async () => {
  if (!NativeBluetoothSco?.getBluetoothAudioStatus) {
    return { connected: false, reason: "native_unavailable" };
  }
  try {
    return await NativeBluetoothSco.getBluetoothAudioStatus();
  } catch (err) {
    return { connected: false, reason: err?.message || "status_error" };
  }
};
