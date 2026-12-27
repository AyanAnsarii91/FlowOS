import { Platform } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";
import { globalAction } from "../../../native/system/accessibility/accessibilityService";
import { openInternetPanel } from "../../../native/system/device/systemService";
import {
  getBrightness,
  getVolume,
  openWriteSettings,
  setBrightness,
  setVolume,
} from "../../../native/system/device/deviceUtilsService";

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

const STEP_PERCENT = 20;
const clampPct = (val) => Math.max(0, Math.min(100, Math.round(Number(val) || 0)));

/**
 * SYSTEM_ACTION recipe: Volume, Brightness, Screenshot, Back, Home, Recents,
 * Notifications, Quick Settings, and Internet/Wi-Fi/Bluetooth/Hotspot panels.
 */
export const runSystemRecipe = async (params = {}) => {
  const action = String(params.action || params.setting || "").trim().toUpperCase();
  const stream = String(params.stream || "music").trim().toLowerCase();
  console.log(`[recipe:system] Running action="${action}"`);

  // --- Volume Controls (zero runtime permissions) ---
  if (action === "VOLUME_UP" || action === "VOLUME_DOWN" || action === "VOLUME_MUTE" || action === "VOLUME_SET") {
    let target = 0;
    if (action === "VOLUME_MUTE") {
      target = 0;
    } else if (action === "VOLUME_SET" && Number.isFinite(Number(params.percent))) {
      target = clampPct(params.percent);
    } else {
      const cur = await getVolume(stream);
      const base = cur?.ok ? Number(cur.percent) : 50;
      const step = Number.isFinite(Number(params.percent)) ? Math.abs(Number(params.percent)) : STEP_PERCENT;
      target = clampPct(action === "VOLUME_UP" ? base + step : base - step);
    }
    const res = await setVolume(target, stream);
    if (!res?.ok) {
      return { ok: false, code: "SYSTEM_ACTION_FAILED", context: { setting: "volume", stream, state: "failed" } };
    }
    return {
      ok: true,
      code: action === "VOLUME_MUTE" ? "VOLUME_MUTED" : "VOLUME_UPDATED",
      context: { setting: "volume", stream, percent: target },
    };
  }

  // --- Brightness Controls (requires WRITE_SETTINGS) ---
  if (action === "BRIGHTNESS_UP" || action === "BRIGHTNESS_DOWN" || action === "BRIGHTNESS_SET") {
    let target = 50;
    if (action === "BRIGHTNESS_SET" && Number.isFinite(Number(params.percent))) {
      target = clampPct(params.percent);
    } else {
      const cur = await getBrightness();
      const base = cur?.ok ? Number(cur.percent) : 50;
      const step = Number.isFinite(Number(params.percent)) ? Math.abs(Number(params.percent)) : STEP_PERCENT;
      target = clampPct(action === "BRIGHTNESS_UP" ? base + step : base - step);
    }
    const res = await setBrightness(target);
    if (res?.needsPermission === "WRITE_SETTINGS") {
      await openWriteSettings();
      return { ok: false, code: "NEEDS_WRITE_SETTINGS_PERMISSION", context: { setting: "brightness" } };
    }
    if (!res?.ok) {
      return { ok: false, code: "SYSTEM_ACTION_FAILED", context: { setting: "brightness", state: "failed" } };
    }
    return { ok: true, code: "BRIGHTNESS_UPDATED", context: { setting: "brightness", percent: target } };
  }

  if (action === "INTERNET" || action === "DATA" || action === "WIFI_PANEL") {
    const ok = await openInternetPanel();
    return { ok, code: ok ? "SYSTEM_ACTION_DONE" : "SYSTEM_ACTION_FAILED", context: { setting: action, state: "panel" } };
  }

  const settingKey = action.toLowerCase();
  if (SETTINGS_MAP[settingKey]) {
    if (Platform.OS !== "android") {
      return { ok: false, code: "SYSTEM_ACTION_FAILED", context: { setting: settingKey, state: "android_only" } };
    }
    try {
      await IntentLauncher.startActivityAsync(SETTINGS_MAP[settingKey]);
      return { ok: true, code: "SYSTEM_ACTION_DONE", context: { setting: settingKey, state: "opened" } };
    } catch (err) {
      console.warn(`[recipe:system] Settings failed (${settingKey}):`, err?.message);
      return { ok: false, code: "SYSTEM_ACTION_FAILED", context: { setting: settingKey, state: "failed" } };
    }
  }

  if (GLOBAL_ACTIONS.has(action)) {
    const ok = await globalAction(action);
    return {
      ok,
      code: ok ? "SYSTEM_ACTION_DONE" : "SYSTEM_ACTION_FAILED",
      context: { setting: action.toLowerCase(), state: ok ? "done" : "accessibility_disabled" },
    };
  }

  return { ok: false, code: "SYSTEM_ACTION_FAILED", context: { setting: action || "unknown", state: "unsupported" } };
};
