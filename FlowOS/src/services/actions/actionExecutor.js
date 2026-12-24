import { Platform } from "react-native";
import {
  clickButtonByText,
  isEnabled as isAccessibilityEnabled,
  scroll as performScroll,
  swipe,
  tapAt,
  typeText,
} from "../native/accessibilityService";
import { openUrlWithFallback } from "./recipeUtils";
import { runAlarmRecipe } from "./recipes/alarmRecipe";
import { runYoutubeRecipe } from "./recipes/youtubeRecipe";
import { runInstagramRecipe } from "./recipes/instagramRecipe";
import { runPlayStoreRecipe } from "./recipes/playStoreRecipe";
import { runWhatsappRecipe } from "./recipes/whatsappRecipe";
import { runPhoneRecipe } from "./recipes/phoneRecipe";
import { runSystemRecipe } from "./recipes/systemRecipe";
import { runMediaRecipe } from "./recipes/mediaRecipe";

const APP_SCHEMES = {
  youtube: { url: "vnd.youtube://", fallback: "https://m.youtube.com" },
  spotify: { url: "spotify://", fallback: "https://open.spotify.com" },
  whatsapp: { url: "whatsapp://", fallback: "https://web.whatsapp.com" },
  instagram: { url: "instagram://", fallback: "https://www.instagram.com" },
  maps: { url: Platform.OS === "android" ? "google.navigation:" : "maps://", fallback: "https://maps.google.com" },
  chrome: { url: Platform.OS === "android" ? "googlechrome://" : "googlechromes://", fallback: "https://www.google.com" },
  camera: { url: Platform.OS === "android" ? "intent:#Intent;action=android.media.action.IMAGE_CAPTURE;end" : "camera://", fallback: null },
};

const RECIPE_ROUTES = {
  SET_ALARM: runAlarmRecipe,
  PLAY_YOUTUBE: runYoutubeRecipe,
  INSTAGRAM_REELS: runInstagramRecipe,
  PLAYSTORE_INSTALL: runPlayStoreRecipe,
  PLAY_STORE: runPlayStoreRecipe,
  WHATSAPP_SEND: runWhatsappRecipe,
  WHATSAPP_MSG: runWhatsappRecipe,
  CALL_PHONE: runPhoneRecipe,
  SYSTEM_ACTION: runSystemRecipe,
  OPEN_SETTINGS: runSystemRecipe,
  MEDIA_CONTROL: runMediaRecipe,
};

/**
 * Hybrid Action Router: dispatches known intents to situation-aware daily recipes,
 * falling back to OPEN_APP and generic Accessibility primitives for everything else.
 */
export const executeDeviceAction = async (rawAction) => {
  if (!rawAction || typeof rawAction !== "object") return { ok: true, status: "none" };

  const type = String(rawAction.type || rawAction.action || "").trim().toUpperCase();
  const params = rawAction.payload || rawAction.params || {};
  if (!type || type === "SAVE_MEMORY" || type === "NONE") {
    return { ok: true, status: type === "SAVE_MEMORY" ? "handled_on_server" : "none" };
  }

  try {
    const recipe = RECIPE_ROUTES[type];
    if (recipe) {
      return await recipe(params);
    }

    if (type === "OPEN_APP") {
      const key = String(params.appName || "").trim().toLowerCase();
      const target = APP_SCHEMES[key];
      if (!target) return { ok: false, message: `Sorry, I can't open ${key || "that app"} yet.` };
      const opened = await openUrlWithFallback(target.url, target.fallback);
      return opened ? { ok: true, message: `Opened ${key}.` } : { ok: false, message: `Couldn't open ${key}.` };
    }

    if (!(await isAccessibilityEnabled())) {
      return { ok: false, message: "Please enable FlowOS Accessibility for screen actions." };
    }

    if (type === "SCROLL") {
      const ok = await performScroll(String(params.direction || "down").toLowerCase());
      return { ok, message: ok ? "Scrolled." : "Couldn't scroll right now." };
    }

    if (type === "TAP_TEXT") {
      const text = String(params.text || "").trim();
      if (!text) return { ok: false, message: "Please tell me what to tap." };
      const ok = await clickButtonByText([text], { skipEditable: true });
      return { ok, message: ok ? `Tapped ${text}.` : `Couldn't find "${text}".` };
    }

    if (type === "SWIPE") {
      const ok = await swipe(params.x1, params.y1, params.x2, params.y2, params.durationMs || 280);
      return { ok, message: ok ? "Swiped." : "Couldn't swipe." };
    }

    if (type === "TAP_AT") {
      const ok = await tapAt(params.x, params.y);
      return { ok, message: ok ? "Tapped." : "Couldn't tap." };
    }

    if (type === "TYPE_TEXT") {
      const ok = await typeText(String(params.text || ""));
      return { ok, message: ok ? "Typed text." : "No editable text field focused." };
    }

    return { ok: false, message: "That action isn't supported yet." };
  } catch (error) {
    console.warn(`[actionExecutor] Action "${type}" failed:`, error?.message);
    return { ok: false, message: "Something went wrong running that action." };
  }
};
