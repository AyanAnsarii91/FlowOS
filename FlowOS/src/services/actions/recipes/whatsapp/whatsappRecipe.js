import { clickButtonByText, isEnabled as isAccessibilityEnabled, typeText } from "../../../native/system/accessibility/accessibilityService";
import { openUrlWithFallback, sleep, waitForNode } from "../../recipeUtils";
import { locateAndTap } from "../../../ai/visionClient";

/**
 * WHATSAPP_SEND recipe: open WhatsApp chat/composer → wait for input box
 * (respecting isSafeScreen) → typeText → tap Send / भेजें.
 */
export const runWhatsappRecipe = async (params = {}) => {
  const message = String(params.text || params.message || "").trim();
  const phone = String(params.phone || params.number || "").replace(/[^\d+]/g, "");
  if (!message && !phone) {
    return { ok: false, code: "WHATSAPP_ERROR", context: { contact: "", reason: "missing_message" } };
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
  if (!opened) return { ok: false, code: "WHATSAPP_ERROR", context: { contact: phone, reason: "launch_failed" } };

  if (!(await isAccessibilityEnabled())) {
    return { ok: true, code: "WHATSAPP_DRAFT_READY", context: { contact: phone, messagePreview: message.slice(0, 40) } };
  }

  const inputResult = await waitForNode(
    (nodes) => nodes.find((n) => n?.isEditable || String(n?.className || "").toLowerCase().includes("edittext")),
    { timeoutMs: 4500, intervalMs: 450 }
  );
  if (inputResult.unsafe) {
    return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { contact: phone } };
  }

  if (inputResult.node && message && !phone) {
    await typeText(message);
    await sleep(400);
  }

  let sent = await clickButtonByText(["Send", "भेजें"], { skipEditable: true });
  if (!sent) {
    const vRes = await locateAndTap("the green WhatsApp Send button on the bottom right");
    console.log(`[recipe:whatsapp] vision_fallback instruction="green WhatsApp Send button" ok=${Boolean(vRes?.ok)}`);
    sent = Boolean(vRes?.ok);
  }
  console.log(`[recipe:whatsapp] Send button clicked=${sent}`);
  return {
    ok: true,
    code: sent ? "WHATSAPP_SENT" : "WHATSAPP_DRAFT_READY",
    context: { contact: phone, messagePreview: message.slice(0, 40) },
  };
};
