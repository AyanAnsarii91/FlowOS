import {
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  tapAt,
  typeText,
} from "../native/system/accessibilityService";
import { isSafeScreen } from "../actions/recipeUtils";
import {
  WHATSAPP_PKG,
  findByLabels,
  findContactRow,
  findEditable,
  findSearchTrigger,
  findSendButton,
  getCenter,
  isCurrentChatAlias,
  isInWhatsapp,
  isVisible,
  nodeLabel,
  nodeText,
  norm,
} from "./whatsappTreeHelpers";

export { isCurrentChatAlias };

const MAX_DYNAMIC_STEPS = 6;

const notify = (onProgress, text) => {
  console.log(`[recipe:whatsapp] ${text}`);
  if (typeof onProgress === "function") {
    try { onProgress(text); } catch { /* ignore listener errors */ }
  }
};

const logStep = (step, action, target) => {
  console.log(`[recipe:whatsapp] step=${step} action=${action} target=${String(target || "").slice(0, 48)}`);
};

const fail = (step, code, context = {}) => {
  console.warn(`[recipe:whatsapp] FAIL step=${step} code=${code}`);
  return { ok: false, step, code, context };
};

const succeed = (step, code, context = {}) => {
  console.log(`[recipe:whatsapp] OK step=${step} code=${code}`);
  return { ok: true, step, code, context };
};

const tapNode = async (n) => {
  const c = getCenter(n);
  return c ? tapAt(c.cx, c.cy) : false;
};

const fetchTree = async () => {
  try {
    const raw = await getScreenTree();
    return Array.isArray(raw) ? raw.filter(isVisible) : [];
  } catch {
    return [];
  }
};

const waitForWhatsapp = async () => {
  for (let i = 0; i < 6; i += 1) {
    const nodes = await fetchTree();
    if (isInWhatsapp(nodes)) return nodes;
    await nativeDelay(400);
  }
  return fetchTree();
};

const hasEnteredText = (nodes, expected) => {
  const edit = findEditable(nodes);
  if (!edit) return false;
  const current = norm(nodeText(edit));
  return current.length > 0 && (current.includes(norm(expected).slice(0, 12)) || current.length >= 1);
};

/** Taps the clickable lower-screen Send button on the currently open chat. */
export const sendDraftOnly = async (options = {}) => {
  try {
    const onProgress = options?.onProgress || null;
    if (!(await isAccessibilityEnabled())) {
      return fail("accessibility_check", "WHATSAPP_NEEDS_PERMISSION", { permission: "accessibility" });
    }
    const nodes = await fetchTree();
    if (!isSafeScreen(nodes)) {
      return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp" });
    }
    const sendNode = findSendButton(nodes);
    if (!sendNode) {
      return fail("tap_send", "WHATSAPP_ERROR", { reason: "send_button_not_found" });
    }
    logStep(1, "send_draft_only", nodeLabel(sendNode) || "Send");
    const ok = await tapNode(sendNode);
    if (!ok) return fail("tap_send", "WHATSAPP_ERROR", { reason: "tap_failed" });
    return succeed("sent", "WHATSAPP_SENT", { app: "WhatsApp" });
  } catch (err) {
    return fail("unhandled_error", "WHATSAPP_ERROR", { reason: err?.message || "unknown_error" });
  }
};

/**
 * SEND_WHATSAPP: Dynamic getScreenTree() + nativeDelay() loop (max 6 steps).
 * Zero hardcoded viewIds — works across Android phones & app versions.
 */
export const runSendWhatsapp = async (params = {}, options = {}) => {
  try {
    const onProgress = options?.onProgress || params?.onProgress || null;
    const contactName = String(params.contactName || params.contact || "").trim();
    const message = String(params.message || params.text || "").trim();
    const confirmBeforeSend = Boolean(options?.confirmBeforeSend ?? params?.confirmBeforeSend ?? false);
    console.log(
      `[recipe:whatsapp] START SEND_WHATSAPP contact="${contactName}" len=${message.length} confirmBeforeSend=${confirmBeforeSend}`
    );

    if (!(await isAccessibilityEnabled())) {
      return fail("accessibility_check", "WHATSAPP_NEEDS_PERMISSION", { permission: "accessibility", contact: contactName });
    }

    if (!message) {
      const currentNodes = await fetchTree();
      if (!isSafeScreen(currentNodes)) {
        return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp", contact: contactName });
      }
      const edit = findEditable(currentNodes);
      if (edit && (nodeText(edit).length > 0 || Boolean(findSendButton(currentNodes)))) {
        console.log("[recipe:whatsapp] empty_message_draft_send=true");
        return sendDraftOnly(options);
      }
      return fail("validate", "WHATSAPP_ERROR", { contact: contactName, reason: "missing_message" });
    }

    let nodes = [];
    let chatOpened = false;
    let typedContact = false;
    let typedMessage = false;

    if (isCurrentChatAlias(contactName)) {
      const currentNodes = await fetchTree();
      if (!isSafeScreen(currentNodes)) {
        return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp", contact: contactName });
      }
      if (findEditable(currentNodes)) {
        console.log("[recipe:whatsapp] in_chat_fast_path=true");
        nodes = currentNodes;
        chatOpened = true;
      }
    }

    if (!chatOpened) {
      if (!contactName) {
        return fail("validate", "WHATSAPP_CONTACT_NOT_FOUND", { contact: "" });
      }
      notify(onProgress, "opening");
      if (!(await launchAppByPackage(WHATSAPP_PKG))) {
        return fail("launch", "WHATSAPP_ERROR", { contact: contactName, reason: "app_not_installed" });
      }
      await nativeDelay(500);
      nodes = await waitForWhatsapp();
    }

    for (let step = 1; step <= MAX_DYNAMIC_STEPS; step += 1) {
      if (nodes.length === 0) nodes = await fetchTree();
      if (!isSafeScreen(nodes)) {
        return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp", contact: contactName });
      }

      if (chatOpened && typedMessage) {
        if (confirmBeforeSend) {
          console.log("[recipe:whatsapp] draft_ready=true waiting_for_confirm");
          return {
            ok: true,
            step: "draft_ready",
            waitingForConfirm: true,
            code: "WHATSAPP_DRAFT_READY",
            context: { contact: contactName, messagePreview: message.slice(0, 40) },
          };
        }
        const sendNode = findSendButton(nodes);
        if (sendNode) {
          logStep(step, "tap_send", nodeLabel(sendNode) || "Send");
          if (await tapNode(sendNode)) {
            return succeed("sent", "WHATSAPP_SENT", { contact: contactName, messagePreview: message.slice(0, 40) });
          }
        }
        await nativeDelay(350);
        nodes = await fetchTree();
        continue;
      }

      if (chatOpened && !typedMessage) {
        const edit = findEditable(nodes);
        if (edit) {
          logStep(step, "type_message", nodeLabel(edit) || "message_input");
          await tapNode(edit);
          await nativeDelay(200);
          const ok = await typeText(message);
          await nativeDelay(350);
          nodes = await fetchTree();
          if (ok || hasEnteredText(nodes, message)) {
            typedMessage = true;
            continue;
          }
        }
        await nativeDelay(350);
        nodes = await fetchTree();
        continue;
      }

      const contactNode = findContactRow(nodes, contactName);
      if (contactNode) {
        logStep(step, "tap_contact", nodeLabel(contactNode));
        if (await tapNode(contactNode)) {
          await nativeDelay(600);
          nodes = await fetchTree();
          if (findEditable(nodes)) { chatOpened = true; continue; }
        }
      }

      const searchEdit = findEditable(nodes);
      if (searchEdit && !typedContact) {
        logStep(step, "type_contact", contactName);
        await tapNode(searchEdit);
        await nativeDelay(200);
        await typeText(contactName);
        typedContact = true;
        await nativeDelay(700);
        nodes = await fetchTree();
        continue;
      }

      const searchTrigger = findSearchTrigger(nodes);
      if (searchTrigger && !typedContact) {
        logStep(step, "tap_search", nodeLabel(searchTrigger));
        await tapNode(searchTrigger);
        await nativeDelay(450);
        nodes = await fetchTree();
        continue;
      }

      logStep(step, "wait", "refreshing_screen_tree");
      await nativeDelay(450);
      nodes = await fetchTree();
    }

    return fail("dynamic_loop", "WHATSAPP_CONTACT_NOT_FOUND", { contact: contactName, messagePreview: message.slice(0, 40) });
  } catch (err) {
    return fail("unhandled_error", "WHATSAPP_ERROR", { contact: params?.contactName || "", reason: err?.message || "unknown_error" });
  }
};

/** CALL_WHATSAPP: Dynamic getScreenTree() + nativeDelay() loop for audio/video call. */
export const runCallWhatsapp = async (params = {}, options = {}) => {
  try {
    const onProgress = options?.onProgress || params?.onProgress || null;
    const contactName = String(params.contactName || params.contact || "").trim();
    const callType = String(params.callType || "audio").trim().toLowerCase() === "video" ? "video" : "audio";
    console.log(`[recipe:whatsapp] START CALL_WHATSAPP contact="${contactName}" type=${callType}`);

    if (!contactName) return fail("validate", "WHATSAPP_CONTACT_NOT_FOUND", { contact: "" });
    if (!(await isAccessibilityEnabled())) {
      return fail("accessibility_check", "WHATSAPP_NEEDS_PERMISSION", { permission: "accessibility", contact: contactName });
    }

    notify(onProgress, "opening");
    if (!(await launchAppByPackage(WHATSAPP_PKG))) {
      return fail("launch", "WHATSAPP_ERROR", { contact: contactName, reason: "app_not_installed" });
    }

    await nativeDelay(500);
    let nodes = await waitForWhatsapp();
    let chatOpened = false;
    let typedContact = false;
    const callLabels = callType === "video"
      ? ["video call", "वीडियो कॉल"]
      : ["voice call", "audio call", "वॉइस कॉल"];

    for (let step = 1; step <= MAX_DYNAMIC_STEPS; step += 1) {
      if (nodes.length === 0) nodes = await fetchTree();
      if (!isSafeScreen(nodes)) {
        return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp", contact: contactName });
      }

      if (chatOpened) {
        const callBtn =
          findByLabels(nodes, callLabels, { requireClickable: true }) ||
          findByLabels(nodes, callLabels);
        if (callBtn) {
          logStep(step, `tap_${callType}_call`, nodeLabel(callBtn));
          if (await tapNode(callBtn)) {
            return succeed("calling", "WHATSAPP_CALL_STARTED", { contact: contactName, callType });
          }
        }
        await nativeDelay(350);
        nodes = await fetchTree();
        continue;
      }

      const contactNode = findContactRow(nodes, contactName);
      if (contactNode) {
        logStep(step, "tap_contact", nodeLabel(contactNode));
        if (await tapNode(contactNode)) {
          await nativeDelay(600);
          nodes = await fetchTree();
          if (findEditable(nodes)) { chatOpened = true; continue; }
        }
      }

      const edit = findEditable(nodes);
      if (edit && !typedContact) {
        logStep(step, "type_contact", contactName);
        await tapNode(edit);
        await nativeDelay(200);
        await typeText(contactName);
        typedContact = true;
        await nativeDelay(700);
        nodes = await fetchTree();
        continue;
      }

      const search = findSearchTrigger(nodes);
      if (search && !typedContact) {
        logStep(step, "tap_search", nodeLabel(search));
        await tapNode(search);
        await nativeDelay(450);
        nodes = await fetchTree();
        continue;
      }

      logStep(step, "wait", "refreshing_screen_tree");
      await nativeDelay(450);
      nodes = await fetchTree();
    }

    return fail("dynamic_loop", "WHATSAPP_CONTACT_NOT_FOUND", { contact: contactName, callType });
  } catch (err) {
    return fail("unhandled_error", "WHATSAPP_ERROR", { contact: params?.contactName || "", reason: err?.message || "unknown_error" });
  }
};
