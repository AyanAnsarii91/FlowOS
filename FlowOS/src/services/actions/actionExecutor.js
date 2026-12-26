import { Linking, Platform } from "react-native";
import Constants from "expo-constants";
import {
  clickButtonByText,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  scroll as performScroll,
  swipe,
  tapAt,
  typeText,
} from "../native/system/accessibilityService";
import { openUrlWithFallback } from "./recipeUtils";
import { askAboutScreen } from "../ai/visionClient";
import { getInstalledApps } from "../native/system/deviceExtraService";
import { deleteItem } from "../native/system/filesService";
import { runFileActionRecipe } from "./recipes/files/fileActionRecipe";
import { runAlarmRecipe } from "./recipes/system/alarmRecipe";
import { runYoutubeRecipe } from "./recipes/media/youtubeRecipe";
import { publishInstagramConfirmed, runInstagramAction, runIgReelsFlow, sendStoryReplyConfirmed } from "./recipes/instagram";
import { runPlayStoreCancel, runPlayStoreRecipe, runPlayStoreUpdateAll } from "./recipes/playstore";
import { runCallWhatsapp, runSendWhatsapp, sendDraftOnly } from "../automation/whatsappRecipe";
import { runPhoneRecipe } from "./recipes/system/phoneRecipe";
import { runSystemRecipe } from "./recipes/system/systemRecipe";
import { runMediaRecipe } from "./recipes/media/mediaRecipe";
import { runAddToCart, runCheckoutGuard, runGetOrderStatus } from "./recipes/commerce/commerceRecipe";

const APP_SCHEMES = {
  youtube: { packageName: "com.google.android.youtube", url: "vnd.youtube://", fallback: "https://m.youtube.com" },
  spotify: { packageName: "com.spotify.music", url: "spotify://", fallback: "https://open.spotify.com" },
  whatsapp: { packageName: "com.whatsapp", url: "whatsapp://", fallback: "https://web.whatsapp.com" },
  instagram: { packageName: "com.instagram.android", url: "instagram://", fallback: "https://www.instagram.com" },
  maps: { packageName: "com.google.android.apps.maps", url: Platform.OS === "android" ? "google.navigation:" : "maps://", fallback: "https://maps.google.com" },
  chrome: { packageName: "com.android.chrome", url: Platform.OS === "android" ? "googlechrome://" : "googlechromes://", fallback: "https://www.google.com" },
  amazon: { packageName: "in.amazon.mShop.android.shopping", url: "https://www.amazon.in", fallback: "https://www.amazon.in" },
  flipkart: { packageName: "com.flipkart.android", url: "https://www.flipkart.com", fallback: "https://www.flipkart.com" },
  playstore: { packageName: "com.android.vending", url: "market://launch?id=com.android.vending", fallback: "https://play.google.com/store" },
  googleplay: { packageName: "com.android.vending", url: "market://launch?id=com.android.vending", fallback: "https://play.google.com/store" },
  telegram: { packageName: "org.telegram.messenger", url: "tg://", fallback: "https://t.me" },
  camera: { url: Platform.OS === "android" ? "intent:#Intent;action=android.media.action.IMAGE_CAPTURE;end" : "camera://", fallback: null },
};

const normalizeAppToken = (raw = "") => String(raw).toLowerCase().replace(/[^a-z0-9]/g, "");

let installedAppsCache = { ts: 0, apps: [] };
const APPS_CACHE_TTL_MS = 60000;

const findInstalledAppByName = async (rawName) => {
  const token = normalizeAppToken(rawName);
  if (!token) return null;
  try {
    const now = Date.now();
    if (!installedAppsCache.apps.length || now - installedAppsCache.ts > APPS_CACHE_TTL_MS) {
      const res = await getInstalledApps({ includeSystem: true });
      if (res?.ok && Array.isArray(res.apps)) {
        installedAppsCache = { ts: now, apps: res.apps };
      }
    }
    let best = null;
    let bestScore = 0;
    for (const app of installedAppsCache.apps) {
      const lbl = normalizeAppToken(app?.label);
      const pkg = normalizeAppToken(app?.packageName);
      let score = 0;
      if (lbl === token || pkg === token) score = 100;
      else if (lbl && (lbl.startsWith(token) || token.startsWith(lbl))) score = 80;
      else if (lbl && lbl.includes(token)) score = 60;
      else if (pkg && pkg.includes(token)) score = 40;
      if (score > bestScore) {
        bestScore = score;
        best = app;
      }
    }
    return best;
  } catch {
    return null;
  }
};

const resolveAppEntry = (rawName = "") => {
  const token = normalizeAppToken(rawName);
  if (!token) return null;
  if (APP_SCHEMES[token]) return { key: token, ...APP_SCHEMES[token] };
  const fuzzyKey = Object.keys(APP_SCHEMES).find((k) => k.includes(token) || token.includes(k));
  return fuzzyKey ? { key: fuzzyKey, ...APP_SCHEMES[fuzzyKey] } : null;
};

const returnToSelfApp = async () => {
  if (Platform.OS !== "android") return { ok: false, message: "App return is supported on Android only." };
  const selfPackage =
    Constants.expoConfig?.android?.package ||
    Constants.manifest2?.extra?.expoClient?.android?.package ||
    null;
  if (!selfPackage) return { ok: false, message: "Unable to resolve FlowOS package name." };
  const launched = await launchAppByPackage(selfPackage);
  return launched ? { ok: true, message: "Returned to app." } : { ok: false, message: "Couldn't bring the app to the front." };
};

const RECIPE_ROUTES = {
  SET_ALARM: runAlarmRecipe,
  PLAY_YOUTUBE: runYoutubeRecipe,
  INSTAGRAM_REELS: runIgReelsFlow,
  INSTAGRAM_ACTION: runInstagramAction,
  PLAYSTORE_INSTALL: runPlayStoreRecipe,
  PLAYSTORE_UPDATE_ALL: runPlayStoreUpdateAll,
  PLAYSTORE_CANCEL: runPlayStoreCancel,
  PLAY_STORE: runPlayStoreRecipe,
  WHATSAPP_SEND: runSendWhatsapp,
  WHATSAPP_MSG: runSendWhatsapp,
  SEND_WHATSAPP: runSendWhatsapp,
  CALL_WHATSAPP: runCallWhatsapp,
  CALL_PHONE: runPhoneRecipe,
  MAKE_CALL: runPhoneRecipe,
  CALL_CONTACT: runPhoneRecipe,
  SYSTEM_ACTION: runSystemRecipe,
  OPEN_SETTINGS: runSystemRecipe,
  MEDIA_CONTROL: runMediaRecipe,
  FILE_ACTION: runFileActionRecipe,
  GET_ORDER_STATUS: runGetOrderStatus,
  ADD_TO_CART: runAddToCart,
  CHECKOUT_GUARD: runCheckoutGuard,
};

let pendingAction = null;

export const getPendingAction = () => pendingAction;

export const setPendingAction = (action) => {
  pendingAction = action ? { ...action, ts: action.ts || Date.now() } : null;
  if (pendingAction) {
    console.log(`[action] pendingAction set type=${pendingAction.type}`);
  }
};

export const clearPendingAction = () => {
  if (pendingAction) {
    console.log("[action:whatsapp] phase=pending status=cleared reason=user_or_done");
  }
  pendingAction = null;
};

/**
 * Hybrid Action Router: dispatches known intents to situation-aware daily recipes,
 * falling back to OPEN_APP and generic Accessibility primitives for everything else.
 */
const NOOP_ACTION_TYPES = new Set(["", "NONE", "NULL", "UNDEFINED", "NOOP"]);

export const executeDeviceAction = async (rawAction, options = {}) => {
  if (!rawAction || typeof rawAction !== "object") return { ok: true, status: "none" };

  const type = String(rawAction.type || rawAction.action || "").trim().toUpperCase();
  const params = rawAction.payload || rawAction.params || {};
  if (NOOP_ACTION_TYPES.has(type) || type === "SAVE_MEMORY") {
    return { ok: true, status: type === "SAVE_MEMORY" ? "handled_on_server" : "none" };
  }

  try {
    if (type === "CONFIRM_ACTION") {
      if (pendingAction?.type === "IG_PUBLISH") {
        const pubRes = await publishInstagramConfirmed({
          mode: pendingAction.mode || "post",
          caption: pendingAction.caption || "",
          location: pendingAction.location || "",
        });
        if (pubRes?.ok) pendingAction = null;
        return pubRes;
      }
      if (pendingAction?.type === "IG_STORY_REPLY" && pendingAction.replyText) {
        const payload = { handle: pendingAction.handle || "", replyText: pendingAction.replyText };
        const replyRes = await sendStoryReplyConfirmed(payload);
        if (replyRes?.ok) pendingAction = null;
        return replyRes;
      }
      if (pendingAction?.type === "FILE_DELETE" && pendingAction.path) {
        const targetPath = pendingAction.path;
        const delRes = await deleteItem(targetPath);
        pendingAction = null;
        console.log(`[action:files] phase=confirm_delete status=${delRes?.ok ? "ok" : "fail"}`);
        return delRes?.ok
          ? { ok: true, code: "FILE_DELETED", context: { path: targetPath } }
          : { ok: false, code: "FILE_ERROR", context: { op: "delete", path: targetPath, reason: delRes?.reason || "delete_failed" } };
      }
      const res = await sendDraftOnly(options);
      console.log(
        `[action:whatsapp] phase=confirm status=${res?.ok ? "ok" : "fail"} reason=${res?.reason || "none"}`
      );
      if (res?.ok) pendingAction = null;
      return res;
    }

    if (type === "CANCEL_ACTION") {
      clearPendingAction();
      return { ok: true, status: "cancelled", message: "Theek hai, cancel kar diya." };
    }

    if (type === "MODIFY_DRAFT") {
      const nextMsg = String(params.message || params.text || "").trim();
      if (!nextMsg) {
        return { ok: false, status: "missing_message", message: "Naya message batayein." };
      }
      const res = await runSendWhatsapp(
        { contactName: "__CURRENT_CHAT__", message: nextMsg },
        { ...options, confirmBeforeSend: true }
      );
      if (res?.waitingForConfirm) {
        pendingAction = {
          type: "WHATSAPP_DRAFT",
          contact: pendingAction?.contact || "",
          message: nextMsg,
          ts: Date.now(),
        };
      }
      console.log(
        `[action:whatsapp] phase=modify_draft status=${res?.ok ? "ok" : "fail"} reason=${res?.reason || "none"}`
      );
      return res;
    }

    const recipe = RECIPE_ROUTES[type];
    if (recipe) {
      const execStart = Date.now();
      const res = await recipe(params, options);
      if (type === "FILE_ACTION") {
        console.log(
          `[exec:timing] action=FILE_ACTION ms=${Date.now() - execStart} ok=${Boolean(res?.ok)} code=${res?.code || "none"}`
        );
      }
      if (type === "INSTAGRAM_ACTION" && res?.waitingForConfirm && res?.pendingType === "IG_PUBLISH") {
        pendingAction = {
          type: "IG_PUBLISH",
          mode: res?.context?.mode || "post",
          caption: res?.context?.caption || "",
          location: res?.context?.location || "",
          ts: Date.now(),
        };
        console.log("[action:instagram] phase=dispatch status=waiting_for_confirm type=IG_PUBLISH");
      }
      if (type === "INSTAGRAM_ACTION" && res?.waitingForConfirm && res?.pendingType === "IG_STORY_REPLY") {
        pendingAction = {
          type: "IG_STORY_REPLY",
          handle: res?.context?.handle || "",
          replyText: res?.context?.replyText || "",
          ts: Date.now(),
        };
        console.log("[action:instagram] phase=dispatch status=waiting_for_confirm type=IG_STORY_REPLY");
      }
      if (type === "FILE_ACTION" && res?.waitingForConfirm && res?.pendingType === "FILE_DELETE") {
        pendingAction = {
          type: "FILE_DELETE",
          path: res?.context?.path || res?.context?.target || "",
          ts: Date.now(),
        };
        console.log(`[action:files] phase=dispatch status=waiting_for_confirm path="${pendingAction.path}"`);
      }
      if (type === "SEND_WHATSAPP" || type === "WHATSAPP_SEND") {
        if (res?.waitingForConfirm) {
          pendingAction = {
            type: "WHATSAPP_DRAFT",
            contact: params.contactName || params.contact || "",
            message: params.message || params.text || "",
            ts: Date.now(),
          };
          console.log(
            "[action:whatsapp] phase=dispatch status=waiting_for_confirm reason=draft_ready"
          );
        } else {
          if (res?.ok) pendingAction = null;
          console.log(
            `[action:whatsapp] phase=dispatch status=${res?.ok ? "ok" : "fail"} reason=${res?.reason || "none"}`
          );
        }
      }
      return res;
    }

    if (type === "SCREEN_QUERY") {
      const question = String(params.question || params.query || "What is on the screen right now?").trim();
      const res = await askAboutScreen(question);
      return {
        ok: Boolean(res?.ok),
        status: res?.ok ? "answered" : "vision_failed",
        message: res?.answer || "I couldn't read the screen right now.",
      };
    }

    if (type === "RETURN_TO_FLOW") {
      return await returnToSelfApp();
    }

    if (type === "OPEN_APP") {
      const openStart = Date.now();
      const finishOpen = (res) => {
        console.log(
          `[exec:timing] action=OPEN_APP ms=${Date.now() - openStart} ok=${Boolean(res?.ok)} code=${res?.code || "none"}`
        );
        return res;
      };
      const explicitPkg = String(params.packageName || "").trim();
      const rawName = String(params.appName || explicitPkg || "").trim();
      if (explicitPkg) {
        const launched = await launchAppByPackage(explicitPkg);
        if (launched) {
          clearPendingAction();
          return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName || explicitPkg } });
        }
      }
      const token = normalizeAppToken(rawName);
      if (token === "settings" || token === "setting") {
        await Linking.openSettings();
        return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: "Settings" } });
      }

      // 1. Dynamic lookup across all installed device apps (zero hardcoded limits)
      const installedMatch = await findInstalledAppByName(rawName);
      if (installedMatch?.packageName) {
        const launched = await launchAppByPackage(installedMatch.packageName);
        if (launched) {
          clearPendingAction();
          console.log(`[action:open_app] matched="${installedMatch.label}" pkg=${installedMatch.packageName}`);
          return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: installedMatch.label || rawName } });
        }
      }

      // 2. Fast-path dictionary & URL scheme fallback
      const target = resolveAppEntry(rawName);
      if (target) {
        if (target.packageName) {
          const launched = await launchAppByPackage(target.packageName);
          if (launched) {
            clearPendingAction();
            return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName } });
          }
        }
        const opened = await openUrlWithFallback(target.url, target.fallback);
        return finishOpen(
          opened
            ? { ok: true, code: "APP_OPENED", context: { appName: rawName } }
            : { ok: false, code: "APP_NOT_FOUND", context: { appName: rawName } }
        );
      }

      if (rawName.includes(".") && (await launchAppByPackage(rawName))) {
        clearPendingAction();
        return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName } });
      }
      return finishOpen({ ok: false, code: "APP_NOT_FOUND", context: { appName: rawName } });
    }

    if (!(await isAccessibilityEnabled())) {
      return { ok: false, message: "Please enable FlowOS Accessibility for screen actions." };
    }

    if (type === "SCROLL") {
      const dir = String(params.direction || "down").trim().toLowerCase();
      if (dir === "top" || dir === "bottom") {
        const stepDir = dir === "top" ? "up" : "down";
        let anyOk = false;
        for (let i = 0; i < 4; i += 1) {
          if (await performScroll(stepDir)) anyOk = true;
          if (i < 3) await nativeDelay(140);
        }
        return { ok: anyOk, code: anyOk ? "SCROLLED" : "SCROLL_FAILED", context: { direction: dir } };
      }
      const safeDir = ["up", "down", "left", "right"].includes(dir) ? dir : "down";
      const ok = await performScroll(safeDir);
      return { ok, code: ok ? "SCROLLED" : "SCROLL_FAILED", context: { direction: safeDir } };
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
