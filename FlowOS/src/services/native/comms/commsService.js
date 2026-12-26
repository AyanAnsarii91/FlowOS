import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const CommsNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowComms") : null;
const ContactsNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowContacts") : null;

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[Comms] native call error:", err?.message || String(err));
    return fallback;
  }
};

/** Sends an SMS directly (requires SEND_SMS runtime permission). */
export const sendSms = (phoneNumber = "", message = "") =>
  CommsNative?.sendSms
    ? safeCall(() => CommsNative.sendSms(String(phoneNumber), String(message)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Reads recent inbox SMS / OTP messages (requires READ_SMS runtime permission). */
export const getRecentSms = (limit = 15) =>
  CommsNative?.getRecentSms
    ? safeCall(() => CommsNative.getRecentSms(Number(limit) || 15), { ok: false, messages: [], reason: "error" })
    : Promise.resolve({ ok: false, messages: [], reason: "native_unavailable" });

/** Queries missed calls from the call log (requires READ_CALL_LOG runtime permission). */
export const getMissedCalls = (limit = 15) =>
  CommsNative?.getMissedCalls
    ? safeCall(() => CommsNative.getMissedCalls(Number(limit) || 15), { ok: false, calls: [], reason: "error" })
    : Promise.resolve({ ok: false, calls: [], reason: "native_unavailable" });

// --- Contacts ---
/** Searches contacts by display name or phone number (requires READ_CONTACTS). */
export const searchContacts = (query = "", limit = 10) =>
  ContactsNative?.searchContacts
    ? safeCall(
        () => ContactsNative.searchContacts(String(query), Number(limit) || 10),
        { ok: false, contacts: [], reason: "error" }
      )
    : Promise.resolve({ ok: false, contacts: [], reason: "native_unavailable" });

/** Inserts a new contact directly via batch insert (requires WRITE_CONTACTS). */
export const addContact = ({ name = "", phoneNumber = "", email = null } = {}) =>
  ContactsNative?.addContact
    ? safeCall(
        () => ContactsNative.addContact(String(name), String(phoneNumber), email ? String(email) : null),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

/** Zero-permission fallback: opens the system Add Contact screen pre-filled. */
export const openAddContactIntent = ({ name = null, phoneNumber = null } = {}) =>
  ContactsNative?.openAddContactIntent
    ? safeCall(
        () => ContactsNative.openAddContactIntent(name ? String(name) : null, phoneNumber ? String(phoneNumber) : null),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
