import {
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  tapAt,
  typeText,
} from "../native/system/accessibility/accessibilityService";
import { searchContacts } from "../native/comms/commsService";
import { isSafeScreen } from "../actions/recipeUtils";
import { createStepTimer } from "../../utils/stepTimer";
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
const WAIT_BUDGET_MS = 5500;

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

const fetchTree = async (timeoutMs = 2800) => {
  try {
    const raw = await Promise.race([
      getScreenTree(),
      new Promise((resolve) => setTimeout(() => resolve([]), timeoutMs)),
    ]);
    return Array.isArray(raw) ? raw.filter(isVisible) : [];
  } catch {
    return [];
  }
};

const checkAccessibilityStable = async () => {
  if (await isAccessibilityEnabled()) return true;
  await nativeDelay(180);
  return isAccessibilityEnabled();
};

const waitForWhatsapp = async () => {
  // Wait up to ~3s past transient empty/black launch transition frames
  for (let i = 0; i < 6; i += 1) {
    const nodes = await fetchTree();
    if (isInWhatsapp(nodes) && nodes.length > 0) return nodes;
    await nativeDelay(500);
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
    if (!(await checkAccessibilityStable())) {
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

    if (!(await checkAccessibilityStable())) {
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
    let emptyMatchPolls = 0;
    let activeContact = contactName;

    if (isCurrentChatAlias(contactName)) {
      const currentNodes = await fetchTree();
      if (!isSafeScreen(currentNodes)) {
        return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp", contact: contactName });
      }
      const edit = findEditable(currentNodes);
      if (edit) {
        console.log("[recipe:whatsapp] in_chat_fast_path=true");
        nodes = currentNodes;
        chatOpened = true;
        // Skip re-typing if the exact draft message is already in the compose box
        if (!confirmBeforeSend && norm(nodeText(edit)) === norm(message)) {
          console.log("[recipe:whatsapp] draft_already_typed=true skipping_retype");
          typedMessage = true;
        }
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
          logStep(step, "type_message", `field=${nodeLabel(edit) || "message_input"} len=${message.length}`);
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

      const contactNode = findContactRow(nodes, activeContact);
      if (contactNode) {
        logStep(step, "tap_contact", nodeLabel(contactNode));
        if (await tapNode(contactNode)) {
          await nativeDelay(600);
          nodes = await fetchTree();
          if (findEditable(nodes)) { chatOpened = true; continue; }
        }
      }

      // Always tap search trigger BEFORE typing if we are not already on a focused search bar
      const searchTrigger = findSearchTrigger(nodes);
      const searchEdit = findEditable(nodes);
      if (searchTrigger && !typedContact && !searchEdit) {
        logStep(step, "tap_search", nodeLabel(searchTrigger));
        await tapNode(searchTrigger);
        await nativeDelay(450);
        nodes = await fetchTree();
        continue;
      }

      if (searchEdit && !typedContact) {
        logStep(step, "type_contact", activeContact);
        await tapNode(searchEdit);
        await nativeDelay(200);
        await typeText(activeContact);
        typedContact = true;
        emptyMatchPolls = 0;
        await nativeDelay(800);
        nodes = await fetchTree();
        continue;
      }

      if (typedContact && !chatOpened) {
        emptyMatchPolls += 1;
        if (emptyMatchPolls === 1) {
          // Try resolving phonetic/STT typo (e.g., "Reetam" -> "Pritam") via local Contacts once
          try {
            const cRes = await searchContacts(activeContact.split(/\s+/).slice(-1)[0] || activeContact, 5);
            const firstMatch = cRes?.ok && Array.isArray(cRes.contacts) ? cRes.contacts[0]?.name : "";
            if (firstMatch && norm(firstMatch) !== norm(activeContact)) {
              console.log(`[recipe:whatsapp] contact_fallback "${activeContact}" -> "${firstMatch}"`);
              activeContact = firstMatch;
              const fallbackRow = findContactRow(nodes, activeContact);
              if (fallbackRow && (await tapNode(fallbackRow))) {
                await nativeDelay(600);
                nodes = await fetchTree();
                if (findEditable(nodes)) { chatOpened = true; continue; }
              }
            }
          } catch { /* safe ignore */ }
        } else if (emptyMatchPolls >= 2) {
          console.warn(`[recipe:whatsapp] fail-fast after ${emptyMatchPolls} empty contact polls`);
          break;
        }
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
    if (!(await checkAccessibilityStable())) {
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
    let emptyMatchPolls = 0;
    let activeContact = contactName;
    const callTimer = createStepTimer("wa:call");
    const callLabels = callType === "video"
      ? ["video call", "वीडियो कॉल"]
      : ["voice call", "audio call", "वॉइस कॉल"];

    for (let step = 1; step <= MAX_DYNAMIC_STEPS; step += 1) {
      if (callTimer.elapsed() > WAIT_BUDGET_MS && !chatOpened) {
        console.warn(`[recipe:whatsapp] CALL wait_budget_exceeded total=${callTimer.elapsed()}ms`);
        break;
      }
      if (nodes.length === 0) nodes = await fetchTree(1800);
      if (!isSafeScreen(nodes)) {
        return fail("safety_check", "PAUSED_SENSITIVE_SCREEN", { app: "WhatsApp", contact: activeContact });
      }

      if (chatOpened) {
        const callBtn =
          findByLabels(nodes, callLabels, { requireClickable: true }) ||
          findByLabels(nodes, callLabels);
        if (callBtn) {
          logStep(step, `tap_${callType}_call`, `${nodeLabel(callBtn)} ${callTimer.mark().fmt}`);
          if (await tapNode(callBtn)) {
            return succeed("calling", "WHATSAPP_CALL_STARTED", { contact: activeContact, callType });
          }
        }
        await nativeDelay(350);
        nodes = await fetchTree(1800);
        continue;
      }

      const contactNode = findContactRow(nodes, activeContact);
      if (contactNode) {
        logStep(step, "tap_contact", `${nodeLabel(contactNode)} ${callTimer.mark().fmt}`);
        if (await tapNode(contactNode)) {
          await nativeDelay(550);
          nodes = await fetchTree(1800);
          if (findEditable(nodes)) { chatOpened = true; continue; }
        }
      }

      // Always tap search trigger BEFORE typing if we are not already on a focused search bar
      const search = findSearchTrigger(nodes);
      const edit = findEditable(nodes);
      if (search && !typedContact && !edit) {
        logStep(step, "tap_search", `${nodeLabel(search)} ${callTimer.mark().fmt}`);
        await tapNode(search);
        await nativeDelay(400);
        nodes = await fetchTree(1800);
        continue;
      }

      if (edit && !typedContact) {
        logStep(step, "type_contact", `${activeContact} ${callTimer.mark().fmt}`);
        await tapNode(edit);
        await nativeDelay(200);
        await typeText(activeContact);
        typedContact = true;
        emptyMatchPolls = 0;
        await nativeDelay(700);
        nodes = await fetchTree(1800);
        continue;
      }

      if (typedContact && !chatOpened) {
        emptyMatchPolls += 1;
        if (emptyMatchPolls === 1) {
          try {
            const cRes = await searchContacts(activeContact.split(/\s+/).slice(-1)[0] || activeContact, 5);
            const firstMatch = cRes?.ok && Array.isArray(cRes.contacts) ? cRes.contacts[0]?.name : "";
            if (firstMatch && norm(firstMatch) !== norm(activeContact)) {
              console.log(`[recipe:whatsapp] call contact_fallback "${activeContact}" -> "${firstMatch}"`);
              activeContact = firstMatch;
            }
          } catch { /* ignore */ }
        } else if (emptyMatchPolls >= 2) {
          console.warn(`[recipe:whatsapp] CALL fail-fast after ${emptyMatchPolls} empty polls ${callTimer.mark().fmt}`);
          break;
        }
      }

      const wStart = Date.now();
      await nativeDelay(350);
      nodes = await fetchTree(1800);
      logStep(step, "wait", `refreshing_screen_tree attempt=${step} node_count=${nodes.length} tree_ms=${Date.now() - wStart} ${callTimer.mark().fmt}`);
    }

    return fail("dynamic_loop", "WHATSAPP_CONTACT_NOT_FOUND", { contact: activeContact, callType });
  } catch (err) {
    return fail("unhandled_error", "WHATSAPP_ERROR", { contact: params?.contactName || "", reason: err?.message || "unknown_error" });
  }
};
