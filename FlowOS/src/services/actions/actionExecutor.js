import { Linking, Platform } from "react-native";
import Constants from "expo-constants";
import {
  clickButtonByText,
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  scroll as performScroll,
  swipe,
  tapAt,
  typeText,
} from "../native/system/accessibility/accessibilityService";
import { getScreenSignature, openUrlWithFallback, resolveFuzzyAppMatch } from "./recipeUtils";
import { askAboutScreen, locateAndTap } from "../ai/visionClient";
import { getActiveSource } from "../ai/liveFrameCache";
import { runCameraAction } from "../camera/cameraActionBridge";
import { getInstalledApps } from "../native/system/device/deviceExtraService";
import { setTorch } from "../native/system/device/jarvisUtilsService";
import { runFileActionRecipe } from "./recipes/files/fileActionRecipe";
import { confirmPendingFileAction } from "./files/fileActionHandlers";
import { runAlarmRecipe } from "./recipes/system/alarmRecipe";
import { runYoutubeRecipe } from "./recipes/media/youtubeRecipe";
import { publishInstagramConfirmed, runInstagramAction, runIgReelsFlow, sendStoryReplyConfirmed } from "./recipes/instagram";
import { runPlayStoreCancel, runPlayStoreRecipe, runPlayStoreUpdateAll } from "./recipes/playstore";
import { runCallWhatsapp, runSendWhatsapp, sendDraftOnly } from "../automation/whatsappRecipe";
import { runPhoneRecipe } from "./recipes/system/phoneRecipe";
import { runSystemRecipe } from "./recipes/system/systemRecipe";
import { runMediaRecipe } from "./recipes/media/mediaRecipe";
import { runAddToCart, runCheckoutGuard, runGetOrderStatus } from "./recipes/commerce/commerceRecipe";
import { runVisualTask } from "../visualAgent/visualActionLoop";
import { abortActiveVisualTask } from "../visualAgent/visualVoiceBridge";
import { executeOutboundCallAgent } from "../calling/callAgentRuntime";
import { recordScreenQueryObservation } from "../autonomousAgent/autonomousContextBridge";
import { recordAppOpen } from "../habits/habitTracker";
import { runAvatarEmoteAction } from "../../avatar/bridge/emoteDispatcher";
import { createStepTimer } from "../../utils/stepTimer";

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
const APPS_CACHE_TTL_MS = 10 * 60 * 1000;

const withTimeoutCap = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);

const findInstalledAppByName = async (rawName) => {
  const token = normalizeAppToken(rawName);
  if (!token) return null;
  try {
    const now = Date.now();
    if (!installedAppsCache.apps.length || now - installedAppsCache.ts > APPS_CACHE_TTL_MS) {
      const res = await withTimeoutCap(getInstalledApps({ includeSystem: false }), 3000);
      if (res?.ok && Array.isArray(res.apps)) {
        installedAppsCache = { ts: now, apps: res.apps };
      }
    }
    return resolveFuzzyAppMatch(rawName, installedAppsCache.apps);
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
  INSTAGRAM_REELS: (params, opts) => runInstagramAction({ ...params, op: params?.op || "reels" }, opts),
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
  if (type === "OPEN_APP" || type === "CAMERA_ACTION" || type === "VISUAL_TASK" || type === "CANCEL_ACTION") abortActiveVisualTask();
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
      if (
        (pendingAction?.type === "FILE_DELETE" || pendingAction?.type === "FILE_OVERWRITE") && pendingAction.path ||
        (pendingAction?.type === "FILE_BULK_DELETE" && Array.isArray(pendingAction.paths))
      ) {
        const res = await confirmPendingFileAction(pendingAction);
        pendingAction = null;
        return res;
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
      if (type === "FILE_ACTION" && res?.waitingForConfirm && (res?.pendingType === "FILE_DELETE" || res?.pendingType === "FILE_OVERWRITE" || res?.pendingType === "FILE_BULK_DELETE")) {
        pendingAction = {
          type: res.pendingType,
          path: res?.context?.path || res?.context?.target || "",
          paths: res?.context?.paths || [],
          permanent: Boolean(res?.permanent || res?.context?.permanent),
          content: res?.context?.content || "",
          ts: Date.now(),
        };
        if (typeof __DEV__ !== "undefined" && __DEV__) {
          console.log(`[action:files] phase=dispatch status=waiting_for_confirm type=${pendingAction.type}`);
        }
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
      const qTimer = createStepTimer("screen_query");
      const question = String(params.question || params.query || "What is on the screen right now?").trim();
      const preferredSource = params.source || getActiveSource() || null;
      const res = await askAboutScreen(question, { includeTts: !options?.skipTts, skipTts: Boolean(options?.skipTts), replyLangOverride: options?.replyLangOverride || null, preferredSource });
      if (res?.ok && res?.answer) {
        recordScreenQueryObservation({ answer: res.answer, source: res.source || preferredSource || "screen" });
      }
      console.log(`[exec:timing] action=SCREEN_QUERY source=${res?.source || preferredSource || "none"} facing=${res?.facing || "none"} ok=${Boolean(res?.ok)} vision_tts_ms=${res?.ttsMs || 0} ${qTimer.mark().fmt}`);
      return {
        ok: Boolean(res?.ok),
        isVisionAnswer: true,
        status: res?.ok ? "answered" : "vision_failed",
        message: res?.answer || (res?.reason === "blank_or_drm_screen" ? "Frame abhi black ya protected dikh raha hai." : "Main abhi visual frame read nahi kar pa raha hoon."),
        answer: res?.answer || "",
        audioBase64: res?.audioBase64 || null,
        mimeType: res?.mimeType || null,
        lipSync: res?.lipSync || null,
        ttsMs: Number(res?.ttsMs) || 0,
      };
    }

    if (type === "CALL_AGENT_OUTBOUND") {
      return executeOutboundCallAgent(params || {}, options || {});
    }

    if (type === "CAMERA_ACTION") {
      const cTimer = createStepTimer("camera_action");
      const res = await runCameraAction(params || {});
      console.log(`[exec:timing] action=CAMERA_ACTION op=${params?.op || "start"} ok=${Boolean(res?.ok)} code=${res?.code || res?.reason || "none"} ${cTimer.mark().fmt}`);
      return res;
    }

    if (type === "RETURN_TO_FLOW") {
      return await returnToSelfApp();
    }

    if (type === "FLASHLIGHT") {
      const enabled = params.enabled !== false && String(params.state || "").toLowerCase() !== "off";
      const res = await setTorch(enabled);
      return { ok: Boolean(res?.ok), code: res?.ok ? (enabled ? "FLASHLIGHT_ON" : "FLASHLIGHT_OFF") : "FLASHLIGHT_ERROR", message: res?.ok ? (enabled ? "Flashlight on kar di." : "Flashlight off kar di.") : "Flashlight control nahi ho paya." };
    }

    if (type === "OPEN_APP") {
      const openTimer = createStepTimer("open_app");
      let resolveMs = 0;
      let launchMs = 0;
      const finishOpen = (res) => {
        if (res?.ok) {
          recordAppOpen({
            packageName: res?.context?.packageName || params?.packageName || "",
            appLabel: res?.context?.appName || params?.appName || "",
          }).catch(() => {});
        }
        if (typeof __DEV__ !== "undefined" && __DEV__) {
          console.log(
            `[exec:timing] action=OPEN_APP resolve_ms=${resolveMs} launch_ms=${launchMs} verify_ms=0 fg_poll_count=0 ${openTimer.mark().fmt} ok=${Boolean(res?.ok)} code=${res?.code || "none"}`
          );
        }
        return res;
      };
      const explicitPkg = String(params.packageName || "").trim();
      const rawName = String(params.appName || explicitPkg || "").trim();
      if (explicitPkg) {
        const l0 = Date.now();
        const launched = await launchAppByPackage(explicitPkg);
        launchMs += Date.now() - l0;
        if (launched) {
          clearPendingAction();
          return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName || explicitPkg } });
        }
      }
      const token = normalizeAppToken(rawName);
      if (token === "settings" || token === "setting") {
        const l0 = Date.now();
        await Linking.openSettings();
        launchMs += Date.now() - l0;
        return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: "Settings" } });
      }

      // 1. Instant fast-path dictionary FIRST (< 5ms, avoids cold 8-11s package scan)
      const target = resolveAppEntry(rawName);
      if (target) {
        if (target.packageName) {
          const l0 = Date.now();
          const launched = await launchAppByPackage(target.packageName);
          launchMs += Date.now() - l0;
          if (launched) {
            clearPendingAction();
            return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName } });
          }
        }
        const l0 = Date.now();
        const opened = await openUrlWithFallback(target.url, target.fallback);
        launchMs += Date.now() - l0;
        if (opened) {
          return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName } });
        }
      }

      // 2. Dynamic lookup across cached user apps (3s cap, 10m TTL)
      const r0 = Date.now();
      const installedMatch = await findInstalledAppByName(rawName);
      resolveMs += Date.now() - r0;
      if (installedMatch?.packageName) {
        const l0 = Date.now();
        const launched = await launchAppByPackage(installedMatch.packageName);
        launchMs += Date.now() - l0;
        if (launched) {
          clearPendingAction();
          if (typeof __DEV__ !== "undefined" && __DEV__) {
            console.log(`[action:open_app] matched="${installedMatch.label}" pkg=${installedMatch.packageName}`);
          }
          return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: installedMatch.label || rawName, packageName: installedMatch.packageName } });
        }
      }

      if (rawName.includes(".")) {
        const l0 = Date.now();
        if (await launchAppByPackage(rawName)) { launchMs += Date.now() - l0; clearPendingAction(); return finishOpen({ ok: true, code: "APP_OPENED", context: { appName: rawName } }); }
      }
      return finishOpen({ ok: false, code: "APP_NOT_FOUND", context: { appName: rawName } });
    }

    if (type === "AVATAR_EMOTE") return runAvatarEmoteAction(params, options);

    if (!(await isAccessibilityEnabled())) {
      return { ok: false, message: "Please enable FlowOS Accessibility for screen actions." };
    }

    if (type === "SCROLL") {
      const sTimer = createStepTimer("scroll");
      const dir = String(params.direction || "down").trim().toLowerCase();
      if (dir === "top" || dir === "bottom") {
        const stepDir = dir === "top" ? "up" : "down";
        let anyOk = false;
        for (let i = 0; i < 4; i += 1) {
          if (await performScroll(stepDir)) anyOk = true;
          if (i < 3) await nativeDelay(140);
        }
        console.log(`[exec:timing] action=SCROLL dir=${dir} ${sTimer.mark().fmt} ok=${anyOk}`);
        return { ok: anyOk, code: anyOk ? "SCROLLED" : "SCROLL_FAILED", context: { direction: dir } };
      }
      const safeDir = ["up", "down", "left", "right"].includes(dir) ? dir : "down";
      const ok = await performScroll(safeDir);
      console.log(`[exec:timing] action=SCROLL dir=${safeDir} ${sTimer.mark().fmt} ok=${ok}`);
      return { ok, code: ok ? "SCROLLED" : "SCROLL_FAILED", context: { direction: safeDir } };
    }

    if (type === "TAP_TEXT") {
      const tTimer = createStepTimer("tap_text");
      const text = String(params.text || "").trim();
      if (!text) return { ok: false, message: "Please tell me what to tap." };
      const beforeSig = getScreenSignature(await getScreenTree().catch(() => []));
      let ok = await clickButtonByText([text], { skipEditable: true });
      if (!ok) {
        const tokens = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length >= 3);
        if (tokens.length > 0) {
          const nodes = await getScreenTree();
          const hit = (Array.isArray(nodes) ? nodes : []).find((n) => {
            const lbl = `${n?.text || ""} ${n?.contentDescription || ""}`.toLowerCase();
            return lbl && tokens.filter((tk) => lbl.includes(tk)).length >= Math.min(2, tokens.length);
          });
          const cx = Number(hit?.cx) || Math.round(((Number(hit?.bounds?.left) || 0) + (Number(hit?.bounds?.right) || 0)) / 2);
          const cy = Number(hit?.cy) || Math.round(((Number(hit?.bounds?.top) || 0) + (Number(hit?.bounds?.bottom) || 0)) / 2);
          if (cx > 0 && cy > 0) ok = await tapAt(cx, cy);
        }
      }
      if (ok && beforeSig) {
        await nativeDelay(600);
        const afterSig = getScreenSignature(await getScreenTree().catch(() => []));
        if (afterSig && afterSig === beforeSig) ok = false;
      }
      if (!ok) {
        const vRes = await locateAndTap(text, { verifyChange: true });
        ok = Boolean(vRes?.ok);
      }
      if (typeof __DEV__ !== "undefined" && __DEV__) {
        console.log(`[exec:timing] action=TAP_TEXT target="${text}" ${tTimer.mark().fmt} ok=${ok}`);
      }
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

    // Thin fallback to universal cross-app visual action agent (fast-path recipes stay primary!)
    if (type === "VISUAL_TASK" || params?.visualFallback === true) {
      const goal = String(params?.goal || params?.instruction || params?.text || "").trim();
      if (!goal) return { ok: false, message: "Please tell me what to do on screen." };
      const mergedCallbacks = { ...(params?.callbacks || {}), ...(options?.callbacks || {}) };
      const vRes = await runVisualTask({
        goal,
        maxSteps: Number(params?.maxSteps) || 14,
        language: params?.language === "en" ? "en" : "hinglish",
        autoSendExplicitMessage: params?.autoSendExplicitMessage ?? options?.autoSendExplicitMessage ?? true,
        callbacks: mergedCallbacks,
      });
      return { ok: Boolean(vRes.ok), message: vRes.summary, status: vRes.status, stepsTaken: vRes.stepsTaken, narratedInLoop: Boolean(vRes.narratedInLoop) };
    }

    return { ok: false, message: "That action isn't supported yet." };
  } catch (error) {
    console.warn(`[actionExecutor] Action "${type}" failed:`, error?.message);
    return { ok: false, message: "Something went wrong running that action." };
  }
};
