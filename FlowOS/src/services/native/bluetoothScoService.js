import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeBluetoothSco =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowBluetoothSco")
    : null;

/**
 * Routes microphone input through connected Bluetooth SCO earbuds (Android dev build).
 * Returns false gracefully on Expo Go, iOS, or when no SCO headset is available.
 */
export const startBluetoothSco = async () => {
  if (!NativeBluetoothSco?.startBluetoothSco) return false;
  try {
    return Boolean(await NativeBluetoothSco.startBluetoothSco());
  } catch (err) {
    console.warn("[BluetoothSco] start failed:", err?.message || String(err));
    return false;
  }
};

/**
 * Restores normal Android audio routing and releases Bluetooth SCO cleanly.
 */
export const stopBluetoothSco = async () => {
  if (!NativeBluetoothSco?.stopBluetoothSco) return;
  try {
    await NativeBluetoothSco.stopBluetoothSco();
  } catch (err) {
    console.warn("[BluetoothSco] stop failed:", err?.message || String(err));
  }
};
