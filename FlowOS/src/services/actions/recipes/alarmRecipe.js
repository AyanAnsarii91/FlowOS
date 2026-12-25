import { Platform } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";
import { createDedupeGuard } from "../recipeUtils";

const alarmDedupe = createDedupeGuard(60000);
const GLOBAL_COOLDOWN_MS = 5000;

let isAlarmIntentActive = false;
let lastAlarmLaunchAt = 0;

/**
 * SET_ALARM recipe: in-flight lock + 5s global cooldown + 60s per-time duplicate guard,
 * preventing concurrent ExpoIntentLauncher.startActivity rejections.
 */
export const runAlarmRecipe = async (params = {}) => {
  if (Platform.OS !== "android") {
    return { ok: false, message: "Setting alarms is supported on Android only." };
  }

  if (isAlarmIntentActive) {
    console.log("[recipe:alarm] Skipped — IntentLauncher already in flight");
    return { ok: true, skipped: true, message: "Clock is already opening." };
  }

  const now = Date.now();
  if (now - lastAlarmLaunchAt < GLOBAL_COOLDOWN_MS) {
    console.log("[recipe:alarm] Skipped — global cooldown active");
    return { ok: true, skipped: true, message: "Alarm was just triggered." };
  }

  const rawH = Number(params.hour);
  const rawM = Number(params.minutes ?? params.minute ?? 0);
  if (!Number.isFinite(rawH)) {
    return { ok: false, message: "Please specify an alarm time." };
  }

  const hour = Math.min(Math.max(Math.round(rawH), 0), 23);
  const minutes = Number.isFinite(rawM) ? Math.min(Math.max(Math.round(rawM), 0), 59) : 0;
  const label = String(params.message || params.label || "FlowOS Alarm").trim();
  const dedupeKey = `SET_ALARM:${hour}:${minutes}`;

  if (alarmDedupe.shouldSkip(dedupeKey)) {
    console.log(`[recipe:alarm] Skipped duplicate ${dedupeKey} within 60s`);
    return { ok: true, skipped: true, message: "Alarm already triggered just now." };
  }

  isAlarmIntentActive = true;
  lastAlarmLaunchAt = now;
  try {
    console.log(`[recipe:alarm] Launching Clock for ${hour}:${String(minutes).padStart(2, "0")} ("${label}")`);
    await IntentLauncher.startActivityAsync("android.intent.action.SET_ALARM", {
      extra: {
        "android.intent.extra.alarm.HOUR": hour,
        "android.intent.extra.alarm.MINUTES": minutes,
        "android.intent.extra.alarm.MESSAGE": label,
        "android.intent.extra.alarm.SKIP_UI": false,
      },
    });
    return { ok: true, message: `Clock opened for ${hour}:${String(minutes).padStart(2, "0")}.` };
  } catch (err) {
    console.warn("[recipe:alarm] Failed:", err?.message);
    return { ok: false, message: "Couldn't open the Clock app." };
  } finally {
    isAlarmIntentActive = false;
  }
};
