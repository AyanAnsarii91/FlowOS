import { openDialer } from "../../native/systemService";

/**
 * CALL_PHONE recipe: validates phone number/query and triggers dialer or direct call.
 */
export const runPhoneRecipe = async (params = {}) => {
  const rawNumber = String(params.number || params.phone || "").trim();
  const autoCall = Boolean(params.autoCall);
  const cleaned = rawNumber.replace(/[^\d+*#]/g, "");

  if (!cleaned || cleaned.replace(/\D/g, "").length < 3) {
    console.log(`[recipe:phone] Invalid number "${rawNumber}"`);
    return { ok: false, message: "Please provide a valid phone number to call." };
  }

  console.log(`[recipe:phone] Opening dialer for ${cleaned} (autoCall=${autoCall})`);
  const ok = await openDialer(cleaned, autoCall);
  return ok
    ? { ok: true, message: autoCall ? `Calling ${cleaned}.` : `Opened dialer for ${cleaned}.` }
    : { ok: false, message: "Couldn't open the Phone dialer." };
};
