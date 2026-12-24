import { Linking, Platform } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";
import {
  clickButtonByText,
  isEnabled as isAccessibilityEnabled,
  scroll as performScroll,
} from "../native/accessibilityService";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const APP_SCHEMES = {
  youtube: { url: "vnd.youtube://", fallback: "https://m.youtube.com" },
  spotify: { url: "spotify://", fallback: "https://open.spotify.com" },
  whatsapp: { url: "whatsapp://", fallback: "https://web.whatsapp.com" },
  instagram: { url: "instagram://", fallback: "https://www.instagram.com" },
  maps: { url: Platform.OS === "android" ? "google.navigation:" : "maps://", fallback: "https://maps.google.com" },
  chrome: { url: Platform.OS === "android" ? "googlechrome://" : "googlechromes://", fallback: "https://www.google.com" },
  camera: { url: Platform.OS === "android" ? "intent:#Intent;action=android.media.action.IMAGE_CAPTURE;end" : "camera://", fallback: null },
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
 * Executes device-side tool actions and returns { ok, status, message } accurately.
 * SAVE_MEMORY is handled on the backend.
 */
export const executeDeviceAction = async (action) => {
  if (!action || typeof action !== "object" || !action.type) return { ok: true, status: "none" };

  const type = String(action.type).trim().toUpperCase();
  const payload = action.payload && typeof action.payload === "object" ? action.payload : {};
  if (type === "SAVE_MEMORY") return { ok: true, status: "handled_on_server" };

  try {
    if (type === "OPEN_APP") {
      const key = String(payload.appName || "").trim().toLowerCase();
      const target = APP_SCHEMES[key];
      if (!target) return { ok: false, status: "unsupported_app", message: `Sorry, I can't open ${key || "that app"} yet.` };
      const opened = await openWithFallback(target.url, target.fallback);
      return opened ? { ok: true, status: "opened" } : { ok: false, status: "open_failed", message: `Couldn't open ${key}.` };
    }

    if (type === "SET_ALARM") {
      if (Platform.OS !== "android") return { ok: false, status: "unsupported_os", message: "Setting alarms is supported on Android only." };
      const rawHour = Number(payload.hour);
      const rawMinute = Number(payload.minutes ?? payload.minute ?? 0);
      const hour = Number.isFinite(rawHour) ? Math.min(Math.max(Math.round(rawHour), 0), 23) : 7;
      const minutes = Number.isFinite(rawMinute) ? Math.min(Math.max(Math.round(rawMinute), 0), 59) : 0;
      const message = String(payload.message || payload.label || "FlowOS Alarm");

      // Default SKIP_UI: false so Clock opens reliably with alarm pre-filled even without SET_ALARM permission
      const opened = await launchIntentWithFallback("android.intent.action.SET_ALARM", {
        extra: {
          "android.intent.extra.alarm.HOUR": hour,
          "android.intent.extra.alarm.MINUTES": minutes,
          "android.intent.extra.alarm.MESSAGE": message,
          "android.intent.extra.alarm.SKIP_UI": false,
        },
      });
      return opened
        ? { ok: true, status: "clock_opened" }
        : { ok: false, status: "alarm_failed", message: "Couldn't open the Clock app to set that alarm." };
    }

    if (type === "PLAY_YOUTUBE") {
      const query = String(payload.query || action.query || "").trim();
      if (!query) return { ok: false, status: "missing_query", message: "Please tell me what to play on YouTube." };
      const encoded = encodeURIComponent(query);
      const opened = await openWithFallback(`vnd.youtube://results?search_query=${encoded}`, `https://www.youtube.com/results?search_query=${encoded}`);
      if (!opened) return { ok: false, status: "open_failed", message: "Couldn't open YouTube." };

      if (await isAccessibilityEnabled()) {
        await delay(1800);
        await clickButtonByText([query, "Play", "play"], { skipEditable: true });
      }
      return { ok: true, status: "youtube_opened" };
    }

    if (type === "PLAY_STORE") {
      const query = String(payload.query || action.query || "").trim();
      if (!query) return { ok: false, status: "missing_query", message: "Please tell me which app to search on Play Store." };
      const encoded = encodeURIComponent(query);
      const opened = await openWithFallback(`market://search?q=${encoded}`, `https://play.google.com/store/search?q=${encoded}`);
      if (!opened) return { ok: false, status: "open_failed", message: "Couldn't open Play Store." };

      if (await isAccessibilityEnabled()) {
        await delay(1800);
        const clicked = await clickButtonByText(["Install", "इंस्टॉल करें"]);
        return { ok: true, status: clicked ? "install_tapped" : "search_opened" };
      }
      return { ok: true, status: "search_opened" };
    }

    if (type === "WHATSAPP_MSG") {
      const text = encodeURIComponent(String(payload.text || "").trim());
      const opened = await openWithFallback(`whatsapp://send?text=${text}`, `https://wa.me/?text=${text}`);
      if (!opened) return { ok: false, status: "open_failed", message: "Couldn't open WhatsApp." };

      if (await isAccessibilityEnabled()) {
        await delay(1500);
        await clickButtonByText(["Send", "भेजें"]);
      }
      return { ok: true, status: "whatsapp_opened" };
    }

    if (type === "SCROLL") {
      const direction = String(payload.direction || "down").toLowerCase() === "up" ? "up" : "down";
      if (!(await isAccessibilityEnabled())) {
        console.warn("[actionExecutor] SCROLL skipped: FlowOS Accessibility Service is disabled.");
        return { ok: false, status: "accessibility_disabled", message: "Please enable FlowOS Accessibility in Settings to scroll." };
      }
      const scrolled = await performScroll(direction);
      return scrolled ? { ok: true, status: "scrolled" } : { ok: false, status: "scroll_failed", message: "Couldn't scroll right now." };
    }

    if (type === "TAP_TEXT") {
      const targetText = String(payload.text || "").trim();
      if (!targetText) return { ok: false, status: "missing_text", message: "Please tell me what to tap." };
      if (!(await isAccessibilityEnabled())) {
        console.warn("[actionExecutor] TAP_TEXT skipped: FlowOS Accessibility Service is disabled.");
        return { ok: false, status: "accessibility_disabled", message: "Please enable FlowOS Accessibility in Settings to tap buttons." };
      }
      const tapped = await clickButtonByText([targetText]);
      return tapped ? { ok: true, status: "tapped" } : { ok: false, status: "not_found", message: `Couldn't find "${targetText}" on screen.` };
    }

    if (type === "OPEN_SETTINGS") {
      if (Platform.OS !== "android") return { ok: false, status: "unsupported_os", message: "Device settings intents are Android-only." };
      const key = String(payload.setting || "wifi").trim().toLowerCase();
      const target = SETTINGS_INTENTS[key] || SETTINGS_INTENTS.wifi;
      const opened = await launchIntentWithFallback(target.primary, {}, target.fallback);
      return opened ? { ok: true, status: "settings_opened" } : { ok: false, status: "settings_failed", message: `Couldn't open ${key} settings.` };
    }

    return { ok: false, status: "unknown_action", message: "That action isn't supported yet." };
  } catch (error) {
    console.warn(`[actionExecutor] Action "${type}" failed:`, error?.message);
    return { ok: false, status: "error", message: "Something went wrong running that action." };
  }
};
