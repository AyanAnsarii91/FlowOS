import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";

const KEEP_AWAKE_TAG = "flowos-ambient-session";
const CHANNEL_ID = "flowos-session";
const NOTIFICATION_ID = "flowos-active-session";

let activeNotificationId = null;

const ensureNotificationChannel = async () => {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "FlowOS Ambient Session",
    importance: Notifications.AndroidImportance.LOW,
    vibrationPattern: [0],
    sound: null,
  });
};

/**
 * Starts keep-awake + a persistent sticky notification so Android keeps the
 * 30-minute ambient session alive as cleanly as possible.
 * Note: A true native Android Foreground Service requires a dev build (EAS/prebuild);
 * inside Expo Go this degrades gracefully with a non-fatal warning.
 */
export const startBackgroundSession = async ({ companionName = "Flow" } = {}) => {
  try {
    await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
  } catch (err) {
    console.warn("[backgroundSession] keep-awake unavailable:", err?.message);
  }

  try {
    const perms = await Notifications.getPermissionsAsync();
    const granted = perms.granted || (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) {
      console.warn(
        "[backgroundSession] Notification permission denied; running JS keep-awake fallback only."
      );
      return { ok: true, mode: "keep_awake_only" };
    }

    await ensureNotificationChannel();
    activeNotificationId = await Notifications.scheduleNotificationAsync({
      identifier: NOTIFICATION_ID,
      content: {
        title: `${companionName} is listening`,
        body: "Ambient session active · Bluetooth earbuds ready.",
        sticky: Platform.OS === "android",
        autoDismiss: false,
        priority: Notifications.AndroidNotificationPriority.LOW,
      },
      trigger: null,
    });

    return { ok: true, mode: "notification_active" };
  } catch (err) {
    console.warn(
      "[backgroundSession] Persistent notification unavailable (true Foreground Service requires a native dev build). Using JS fallback:",
      err?.message
    );
    return { ok: true, mode: "js_fallback" };
  }
};

/**
 * Releases keep-awake and dismisses the sticky session notification cleanly.
 */
export const stopBackgroundSession = async () => {
  try {
    await deactivateKeepAwake(KEEP_AWAKE_TAG);
  } catch {
    // safe ignore
  }

  try {
    await Notifications.dismissNotificationAsync(activeNotificationId || NOTIFICATION_ID);
  } catch {
    // safe ignore
  } finally {
    activeNotificationId = null;
  }
};
