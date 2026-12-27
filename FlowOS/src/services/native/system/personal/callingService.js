import { Linking, PermissionsAndroid, Platform } from "react-native";
import { makePhoneCall } from "../accessibility/accessibilityService";
import { searchContacts } from "../../comms/commsService";
import { stopNativeSpeech } from "../../voice/voiceService";
import { setHudStatus } from "../../../hudBridge";
import { ensureRuntimePermission } from "../../../permissions/jitPermissions";

const digitsOnly = (s) => String(s || "").replace(/\D/g, "");
const isPhoneLike = (s) => digitsOnly(s).length >= 3 && /^[\d\s+\-()*#]+$/.test(String(s || "").trim());

const requestCallPhoneSafe = async () => {
  if (Platform.OS !== "android") return false;
  try {
    if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CALL_PHONE)) return true;
    const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
    return status === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
};

/**
 * Safely places a direct call (if CALL_PHONE granted) or opens the system dialer.
 * Calls stopNativeSpeech() and emits HUD status via hudBridge before initiating.
 */
export const dialNumber = async (phoneNumber = "", { label = "" } = {}) => {
  const cleaned = String(phoneNumber || "").replace(/[^\d+*#]/g, "");
  if (digitsOnly(cleaned).length < 3) {
    return { ok: false, code: "CALL_FAILED", context: { target: phoneNumber, reason: "invalid_number" } };
  }

  const displayTarget = label || cleaned;
  try { await stopNativeSpeech(); } catch { /* safe ignore */ }
  setHudStatus(`Calling ${displayTarget}…`, "idle", 3500);

  // Request CALL_PHONE lazily; falls back cleanly to dialer if denied
  await requestCallPhoneSafe();

  try {
    const res = await makePhoneCall(cleaned);
    if (res?.ok) {
      return {
        ok: true,
        code: "CALL_INITIATED",
        context: { target: displayTarget, number: cleaned, mode: res.mode || "dial" },
      };
    }
    await Linking.openURL(`tel:${cleaned}`);
    return { ok: true, code: "CALL_INITIATED", context: { target: displayTarget, number: cleaned, mode: "dial" } };
  } catch (err) {
    return {
      ok: false,
      code: "CALL_FAILED",
      context: { target: displayTarget, reason: err?.message || "dial_failed" },
    };
  }
};

/**
 * Calls a contact by name (lazy READ_CONTACTS lookup + ambiguity guard) or direct number.
 */
export const callContact = async (nameOrNumber = "") => {
  const query = String(nameOrNumber || "").trim();
  if (!query) {
    return { ok: false, code: "CALL_FAILED", context: { target: "", reason: "missing_target" } };
  }
  if (isPhoneLike(query)) {
    return dialNumber(query);
  }

  const perm = await ensureRuntimePermission("READ_CONTACTS", { label: "Contacts" });
  if (!perm.ok) {
    return { ok: false, code: "CALL_NEEDS_CONTACTS_PERMISSION", context: { target: query } };
  }

  const lookup = await searchContacts(query, 8);
  const rawList = lookup?.ok && Array.isArray(lookup.contacts) ? lookup.contacts : [];
  if (rawList.length === 0) {
    return { ok: false, code: "CALL_CONTACT_NOT_FOUND", context: { target: query } };
  }

  // Deduplicate by normalized digits
  const seen = new Set();
  const unique = [];
  for (const c of rawList) {
    const key = digitsOnly(c?.phone).slice(-10);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push({ name: String(c?.name || query).trim(), phone: String(c?.phone || "").trim() });
  }

  if (unique.length === 0) {
    return { ok: false, code: "CALL_CONTACT_NOT_FOUND", context: { target: query } };
  }

  if (unique.length > 1) {
    const names = unique.slice(0, 4).map((c) => c.name);
    setHudStatus("Multiple contacts found", "idle", 3000);
    return {
      ok: false,
      code: "CALL_AMBIGUOUS_CONTACT",
      context: { target: query, matches: names },
    };
  }

  return dialNumber(unique[0].phone, { label: unique[0].name });
};
