import { clickButtonByText, isEnabled as isAccessibilityEnabled, typeText } from "../../native/accessibilityService";
import { openUrlWithFallback, sleep, waitForNode } from "../recipeUtils";

/**
 * WHATSAPP_SEND recipe: open WhatsApp chat/composer → wait for input box
 * (respecting isSafeScreen) → typeText → tap Send / भेजें.
 */
export const runWhatsappRecipe = async (params = {}) => {
  const message = String(params.text || params.message || "").trim();
  const phone = String(params.phone || params.number || "").replace(/[^\d+]/g, "");
  if (!message && !phone) {
    return { ok: false, message: "Please tell me what message to send on WhatsApp." };
  }

  const encoded = encodeURIComponent(message);
  const deepLink = phone
    ? `whatsapp://send?phone=${phone.replace(/^\+/, "")}&text=${encoded}`
    : `whatsapp://send?text=${encoded}`;
  const webFallback = phone
    ? `https://wa.me/${phone.replace(/^\+/, "")}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;

  console.log(`[recipe:whatsapp] Opening WhatsApp (hasPhone=${Boolean(phone)})`);
  const opened = await openUrlWithFallback(deepLink, webFallback);
  if (!opened) return { ok: false, message: "Couldn't open WhatsApp." };

  if (!(await isAccessibilityEnabled())) {
    return { ok: true, message: "Opened WhatsApp with your message ready." };
  }

  const inputResult = await waitForNode(
    (nodes) => nodes.find((n) => n?.isEditable || String(n?.className || "").toLowerCase().includes("edittext")),
    { timeoutMs: 4500, intervalMs: 450 }
  );
  if (inputResult.unsafe) {
    return { ok: false, skipped: true, message: "Paused on sensitive screen." };
  }

  if (inputResult.node && message && !phone) {
    await typeText(message);
    await sleep(400);
  }

  const sent = await clickButtonByText(["Send", "भेजें"], { skipEditable: true });
  console.log(`[recipe:whatsapp] Send button clicked=${sent}`);
  return {
    ok: true,
    message: sent ? "Message sent on WhatsApp." : "Opened WhatsApp — tap Send when ready.",
  };
};
