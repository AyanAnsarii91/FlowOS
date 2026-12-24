import { Platform } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";
import { globalAction } from "../../native/accessibilityService";
import { openInternetPanel } from "../../native/systemService";

const GLOBAL_ACTIONS = new Set([
  "BACK",
  "HOME",
  "RECENTS",
  "NOTIFICATIONS",
  "QUICK_SETTINGS",
  "POWER_DIALOG",
  "SCREENSHOT",
]);

const SETTINGS_MAP = {
  wifi: "android.settings.WIFI_SETTINGS",
  bluetooth: "android.settings.BLUETOOTH_SETTINGS",
  hotspot: "android.settings.TETHER_SETTINGS",
};

/**
 * SYSTEM_ACTION recipe: Screenshot, Back, Home, Recents, Notifications,
 * Quick Settings, and Internet/Wi-Fi/Bluetooth/Hotspot panels.
 */
export const runSystemRecipe = async (params = {}) => {
  const action = String(params.action || params.setting || "").trim().toUpperCase();
  console.log(`[recipe:system] Running action="${action}"`);

  if (action === "INTERNET" || action === "DATA" || action === "WIFI_PANEL") {
    const ok = await openInternetPanel();
    return ok ? { ok: true, message: "Opened internet panel." } : { ok: false, message: "Couldn't open internet panel." };
  }

  const settingKey = action.toLowerCase();
  if (SETTINGS_MAP[settingKey]) {
    if (Platform.OS !== "android") return { ok: false, message: "Settings intents are Android-only." };
    try {
      await IntentLauncher.startActivityAsync(SETTINGS_MAP[settingKey]);
      return { ok: true, message: `Opened ${settingKey} settings.` };
    } catch (err) {
      console.warn(`[recipe:system] Settings failed (${settingKey}):`, err?.message);
      return { ok: false, message: `Couldn't open ${settingKey} settings.` };
    }
  }

  if (GLOBAL_ACTIONS.has(action)) {
    const ok = await globalAction(action);
    return ok
      ? { ok: true, message: action === "SCREENSHOT" ? "Screenshot captured." : `Done: ${action.toLowerCase()}.` }
      : { ok: false, message: "Please enable FlowOS Accessibility for system controls." };
  }

  return { ok: false, message: `Unsupported system action: ${action || "unknown"}.` };
};
