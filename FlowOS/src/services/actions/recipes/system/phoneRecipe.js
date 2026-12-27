import { callContact, dialNumber } from "../../../native/system/personal/callingService";

/**
 * CALL_PHONE / MAKE_CALL / CALL_CONTACT recipe:
 * Supports both direct phone numbers and contact names (lazy permissions + ambiguity guard).
 */
export const runPhoneRecipe = async (params = {}) => {
  const contactName = String(params.contactName || params.name || "").trim();
  const rawNumber = String(params.number || params.phone || "").trim();

  if (rawNumber && !contactName) {
    console.log(`[recipe:phone] Dialing number=${rawNumber}`);
    return dialNumber(rawNumber);
  }
  const target = contactName || rawNumber;
  console.log(`[recipe:phone] Calling contact="${target}"`);
  return callContact(target);
};
