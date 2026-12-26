import { Linking, Platform, Share } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NativeSystem =
  Platform.OS === "android"
    ? requireOptionalNativeModule("FlowSystem")
    : null;

/** Opens Android dialer (safe ACTION_DIAL) or calls directly (ACTION_CALL if permitted). */
export const openDialer = async (number = "", autoCall = false) => {
  const clean = String(number || "").trim();
  if (!clean) return false;
  try {
    if (NativeSystem?.openDialer) {
      return Boolean(await NativeSystem.openDialer(clean, Boolean(autoCall)));
    }
    await Linking.openURL(`tel:${clean}`);
    return true;
  } catch (err) {
    console.warn("[System] openDialer error:", err?.message || String(err));
    return false;
  }
};

/** Opens Android Internet Connectivity Panel (Wi-Fi / Mobile Data toggles without root). */
export const openInternetPanel = async () => {
  try {
    if (NativeSystem?.openInternetPanel) {
      return Boolean(await NativeSystem.openInternetPanel());
    }
    if (Platform.OS === "android") await Linking.openSettings();
    return true;
  } catch (err) {
    console.warn("[System] openInternetPanel error:", err?.message || String(err));
    return false;
  }
};

/** Opens the SMS composer with pre-filled number and message body. */
export const openSmsComposer = async (number = "", text = "") => {
  try {
    if (NativeSystem?.openSmsComposer) {
      return Boolean(await NativeSystem.openSmsComposer(String(number), String(text)));
    }
    await Linking.openURL(`smsto:${String(number).trim()}?body=${encodeURIComponent(String(text))}`);
    return true;
  } catch (err) {
    console.warn("[System] openSmsComposer error:", err?.message || String(err));
    return false;
  }
};

/** Opens the native Android share sheet with plain text. */
export const shareText = async (text = "") => {
  try {
    if (NativeSystem?.shareText) {
      return Boolean(await NativeSystem.shareText(String(text)));
    }
    await Share.share({ message: String(text) });
    return true;
  } catch (err) {
    console.warn("[System] shareText error:", err?.message || String(err));
    return false;
  }
};

/** Checks whether FlowOS is exempt from Android battery optimizations. Returns { ok, ignoring }. */
export const isIgnoringBatteryOptimizations = async () => {
  if (!NativeSystem?.isIgnoringBatteryOptimizations) {
    return { ok: false, ignoring: false };
  }
  try {
    const res = await NativeSystem.isIgnoringBatteryOptimizations();
    return res && typeof res === "object" ? res : { ok: false, ignoring: false };
  } catch (err) {
    console.warn("[System] isIgnoringBatteryOptimizations error:", err?.message || String(err));
    return { ok: false, ignoring: false };
  }
};

/** Opens Android's battery optimization exemption dialog (falling back to the settings list). */
export const requestIgnoreBatteryOptimizations = async () => {
  try {
    if (NativeSystem?.requestIgnoreBatteryOptimizations) {
      return Boolean(await NativeSystem.requestIgnoreBatteryOptimizations());
    }
    if (Platform.OS === "android") await Linking.openSettings();
    return true;
  } catch (err) {
    console.warn("[System] requestIgnoreBatteryOptimizations error:", err?.message || String(err));
    return false;
  }
};
