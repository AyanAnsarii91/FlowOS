import { Linking, Platform } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";
import { clickButtonByText, isEnabled as isAccessibilityEnabled } from "../native/accessibilityService";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const APP_SCHEMES = {
  youtube: { url: "vnd.youtube://", fallback: "https://m.youtube.com" },
  spotify: { url: "spotify://", fallback: "https://open.spotify.com" },
  whatsapp: { url: "whatsapp://", fallback: "https://web.whatsapp.com" },
  instagram: { url: "instagram://", fallback: "https://www.instagram.com" },
  maps: {
    url: Platform.OS === "android" ? "google.navigation:" : "maps://",
    fallback: "https://maps.google.com",
  },
  chrome: {
    url: Platform.OS === "android" ? "googlechrome://" : "googlechromes://",
    fallback: "https://www.google.com",
  },
  camera: {
    url: Platform.OS === "android" ? "intent:#Intent;action=android.media.action.IMAGE_CAPTURE;end" : "camera://",
    fallback: null,
  },
};

const SETTINGS_INTENTS = {
  wifi: { primary: "android.settings.WIFI_SETTINGS", fallback: "android.settings.WIRELESS_SETTINGS" },
  bluetooth: { primary: "android.settings.BLUETOOTH_SETTINGS", fallback: "android.settings.SETTINGS" },
  hotspot: { primary: "android.settings.TETHER_SETTINGS", fallback: "android.settings.WIRELESS_SETTINGS" },
  internet: { primary: "android.settings.panel.action.INTERNET_CONNECTIVITY", fallback: "android.settings.WIRELESS_SETTINGS" },
  data: { primary: "android.settings.panel.action.INTERNET_CONNECTIVITY", fallback: "android.settings.WIRELESS_SETTINGS" },
};

const openWithFallback = async (primaryUrl, fallbackUrl = null) => {
  try {
    await Linking.openURL(primaryUrl);
    return true;
  } catch (err) {
    console.warn(`[actionExecutor] Failed to open "${primaryUrl}":`, err?.message);
    if (fallbackUrl) {
      try {
        await Linking.openURL(fallbackUrl);
        return true;
      } catch (fallbackErr) {
        console.warn(`[actionExecutor] Fallback failed "${fallbackUrl}":`, fallbackErr?.message);
      }
    }
    return false;
  }
};

const launchIntentWithFallback = async (action, options = {}, fallbackAction = null) => {
  try {
    await IntentLauncher.startActivityAsync(action, options);
    return true;
  } catch (err) {
    console.warn(`[actionExecutor] Intent failed "${action}":`, err?.message);
    if (fallbackAction) {
      try {
        await IntentLauncher.startActivityAsync(fallbackAction);
        return true;
      } catch (fallbackErr) {
        console.warn(`[actionExecutor] Fallback intent failed "${fallbackAction}":`, fallbackErr?.message);
      }
    }
    return false;
  }
};

/**
 * Executes device-side tool actions returned by the FlowOS backend.
 * SAVE_MEMORY is ignored here because the backend handles persistence directly.
 */
export const executeDeviceAction = async (action) => {
  if (!action || typeof action !== "object" || !action.type) return;

  const { type, payload = {} } = action;
  if (type === "SAVE_MEMORY") return;

  try {
    if (type === "OPEN_APP") {
      const key = String(payload.appName || "").trim().toLowerCase();
      const target = APP_SCHEMES[key];
      if (!target) {
        console.warn(`[actionExecutor] Unsupported appName: "${key}"`);
        return;
      }
      await openWithFallback(target.url, target.fallback);
      return;
    }

    if (type === "WHATSAPP_MSG") {
      const text = encodeURIComponent(String(payload.text || "").trim());
      await openWithFallback(`whatsapp://send?text=${text}`, `https://wa.me/?text=${text}`);
      return;
    }

    if (type === "SET_ALARM") {
      if (Platform.OS !== "android") {
        console.warn("[actionExecutor] SET_ALARM intent is Android-only.");
        return;
      }
      const rawHour = Number(payload.hour);
      const rawMinute = Number(payload.minutes ?? payload.minute ?? 0);
      const hour = Number.isFinite(rawHour) ? Math.min(Math.max(Math.round(rawHour), 0), 23) : 7;
      const minutes = Number.isFinite(rawMinute) ? Math.min(Math.max(Math.round(rawMinute), 0), 59) : 0;
      const message = String(payload.message || payload.label || "FlowOS Alarm");

      const baseExtra = {
        "android.intent.extra.alarm.HOUR": hour,
        "android.intent.extra.alarm.MINUTES": minutes,
        "android.intent.extra.alarm.MESSAGE": message,
      };

      try {
        await IntentLauncher.startActivityAsync("android.intent.action.SET_ALARM", {
          extra: { ...baseExtra, "android.intent.extra.alarm.SKIP_UI": true },
        });
      } catch (silentErr) {
        console.warn("[actionExecutor] Silent SET_ALARM blocked, opening Clock UI:", silentErr?.message);
        await launchIntentWithFallback("android.intent.action.SET_ALARM", {
          extra: { ...baseExtra, "android.intent.extra.alarm.SKIP_UI": false },
        });
      }
      return;
    }

    if (type === "PLAY_YOUTUBE" || type === "play_youtube") {
      const query = String(payload.query || action.query || "").trim();
      if (!query) {
        console.warn("[actionExecutor] PLAY_YOUTUBE missing query.");
        return;
      }
      const encoded = encodeURIComponent(query);
      await openWithFallback(
        `vnd.youtube://results?search_query=${encoded}`,
        `https://www.youtube.com/results?search_query=${encoded}`
      );

      const enabled = await isAccessibilityEnabled();
      if (enabled) {
        await delay(1800);
        await clickButtonByText([query, "Play", "play"]);
      }
      return;
    }

    if (type === "OPEN_SETTINGS") {
      if (Platform.OS !== "android") {
        console.warn("[actionExecutor] OPEN_SETTINGS intent is Android-only.");
        return;
      }
      const key = String(payload.setting || "wifi").trim().toLowerCase();
      const target = SETTINGS_INTENTS[key] || SETTINGS_INTENTS.wifi;
      await launchIntentWithFallback(target.primary, {}, target.fallback);
    }
  } catch (error) {
    console.warn(`[actionExecutor] Action "${type}" failed:`, error?.message);
  }
};
