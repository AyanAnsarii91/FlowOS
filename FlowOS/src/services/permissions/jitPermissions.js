import { PermissionsAndroid, Platform } from "react-native";
import { setHudStatus } from "../hudBridge";

/**
 * Just-in-Time (JIT) runtime permission helper.
 * - Never prompts in bulk on app launch.
 * - Requests a single permission only right before a user-triggered action needs it.
 * - Emits a concise HUD status via hudBridge on denial (no crash, no retry loop).
 */
const PERMISSION_MAP = {
  CAMERA: PermissionsAndroid.PERMISSIONS.CAMERA,
  RECORD_AUDIO: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  READ_CALENDAR: PermissionsAndroid.PERMISSIONS.READ_CALENDAR,
  WRITE_CALENDAR: PermissionsAndroid.PERMISSIONS.WRITE_CALENDAR,
  READ_CONTACTS: PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
  READ_CALL_LOG: PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
  READ_SMS: PermissionsAndroid.PERMISSIONS.READ_SMS,
  SEND_SMS: PermissionsAndroid.PERMISSIONS.SEND_SMS,
  ACCESS_FINE_LOCATION: PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
};

/** Checks permission silently without ever showing a system dialog. */
export const hasRuntimePermission = async (key) => {
  if (Platform.OS !== "android") return true;
  const perm = PERMISSION_MAP[key];
  if (!perm) return false;
  try {
    return Boolean(await PermissionsAndroid.check(perm));
  } catch {
    return false;
  }
};

/**
 * Requests a single permission right before the action runs.
 * Returns { ok: boolean, status: "granted" | "denied" | "never_ask_again" | "error" }.
 */
export const ensureRuntimePermission = async (key, { label = key, silent = false } = {}) => {
  if (Platform.OS !== "android") return { ok: true, status: "granted" };
  const perm = PERMISSION_MAP[key];
  if (!perm) return { ok: false, status: "unknown_permission" };

  try {
    if (await PermissionsAndroid.check(perm)) {
      return { ok: true, status: "granted" };
    }
    if (silent) {
      return { ok: false, status: "denied" };
    }
    const status = await PermissionsAndroid.request(perm);
    if (status === PermissionsAndroid.RESULTS.GRANTED) {
      return { ok: true, status: "granted" };
    }
    setHudStatus(`${label} permission denied`, "idle", 2600);
    return {
      ok: false,
      status: status === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? "never_ask_again" : "denied",
    };
  } catch {
    setHudStatus(`${label} permission unavailable`, "idle", 2400);
    return { ok: false, status: "error" };
  }
};
