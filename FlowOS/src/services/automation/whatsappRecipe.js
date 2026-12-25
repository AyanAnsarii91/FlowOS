import {
  clickButtonByText,
  clickByViewId,
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  typeText,
  typeTextIntoTarget,
} from "../native/accessibilityService";
import { isSafeScreen, sleep, tapNodeCenter } from "../actions/recipeUtils";

const WHATSAPP_PKG = "com.whatsapp";
const SEARCH_IDS = ["com.whatsapp:id/my_search_bar_view", "com.whatsapp:id/menuitem_search", "my_search_bar_view", "menuitem_search"];
const SEARCH_LABELS = ["Ask Meta AI or Search", "Search", "खोजें"];
const SEARCH_INPUT_IDS = ["com.whatsapp:id/search_src_text", "search_src_text"];
const CHAT_INPUT_IDS = ["com.whatsapp:id/entry", "entry"];
const SEND_BTN_IDS = ["com.whatsapp:id/send", "send"];
const VIDEO_CALL_IDS = ["com.whatsapp:id/menuitem_video_call", "call_video"];
const AUDIO_CALL_IDS = ["com.whatsapp:id/menuitem_audio_call", "call_audio"];

const notify = (onProgress, text) => {
  console.log(`[recipe:whatsapp] ${text}`);
  if (typeof onProgress === "function") {
    try { onProgress(text); } catch { /* ignore listener errors */ }
  }
};

const withTimeout = (promise, ms, label) => {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}_timeout_${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
};

const safeGetScreenTree = async (label, timeoutMs = 2500) => {
  console.log(`[recipe:whatsapp] ${label} calling getScreenTree...`);
  try {
    const nodes = await withTimeout(getScreenTree(), timeoutMs, `getScreenTree:${label}`);
    const list = Array.isArray(nodes) ? nodes : [];
    const topPkg = list.find((n) => n?.packageName)?.packageName || "unknown";
    console.log(`[recipe:whatsapp] ${label} got ${list.length} nodes (top pkg=${topPkg})`);
    return list;
  } catch (err) {
    console.warn(`[recipe:whatsapp] ${label} getScreenTree error: ${err?.message || String(err)}`);
    return [];
  }
};

const fail = (step, reason, message) => {
  console.warn(`[recipe:whatsapp] FAIL step=${step} reason=${reason} msg="${message}"`);
  return { ok: false, step, reason, message };
};

const succeed = (step, message, onProgress) => {
  notify(onProgress, message);
  return { ok: true, step, reason: null, message };
};

const nodeLabel = (n) => `${n?.text || ""} ${n?.contentDescription || ""}`.trim();
const nodeLabelLower = (n) => nodeLabel(n).toLowerCase();
const nodeViewId = (n) => String(n?.viewIdResourceName || "").toLowerCase();
const isEditNode = (n) =>
  Boolean(n?.isEditable) || String(n?.className || "").toLowerCase().includes("edittext");

/**
 * Matches a chat row by exact -> partial -> fuzzy token overlap (case-insensitive).
 */
const findBestChatRow = (nodes = [], contactName = "") => {
  const lower = contactName.trim().toLowerCase();
  const tokens = lower.split(/\s+/).filter((t) => t.length >= 2);
  if (!lower) return null;

  const candidates = nodes.filter(
    (n) => n && !isEditNode(n) && n.bounds && Number(n.bounds.top) > 180
  );

  // 1. Exact label match
  const exact = candidates.find((n) => {
    const t = String(n.text || "").trim().toLowerCase();
    const d = String(n.contentDescription || "").trim().toLowerCase();
    return t === lower || d === lower;
  });
  if (exact) return { node: exact, matchType: "exact" };

  // 2. Partial substring match
  const partial = candidates.find((n) => nodeLabelLower(n).includes(lower));
  if (partial) return { node: partial, matchType: "partial" };

  // 3. Fuzzy token match (all meaningful tokens or >= 1 token of length >= 4)
  if (tokens.length > 0) {
    const fuzzy = candidates.find((n) => {
      const lbl = nodeLabelLower(n);
      const hits = tokens.filter((tk) => lbl.includes(tk)).length;
      return hits === tokens.length || (tokens.length > 1 && hits >= 1 && lbl.length > 2 && tokens.some((tk) => tk.length >= 4 && lbl.includes(tk)));
    });
    if (fuzzy) return { node: fuzzy, matchType: "fuzzy" };
  }

  return null;
};

const isChatScreenReady = (nodes = []) =>
  nodes.some((n) => {
    const vid = nodeViewId(n);
    const lbl = nodeLabelLower(n);
    return (
      vid.endsWith(":id/entry") ||
      vid.includes("menuitem_video_call") ||
      vid.includes("menuitem_audio_call") ||
      (isEditNode(n) && (lbl.includes("message") || Number(n?.bounds?.top) > 900))
    );
  });

const clickAnyViewId = async (ids = []) => {
  for (const id of ids) {
    const ok = await clickByViewId(id);
    if (ok) {
      console.log(`[recipe:whatsapp] clickByViewId OK id=${id}`);
      return true;
    }
  }
  return false;
};

const observeTree = async (label, attempts = 4, delayMs = 450) => {
  for (let i = 1; i <= attempts; i += 1) {
    const nodes = await safeGetScreenTree(`observe(${label})#${i}/${attempts}`);
    if (nodes.length > 0) return nodes;
    if (i < attempts) await sleep(delayMs);
  }
  return [];
};

const tapSearchBar = async (nodes) => {
  if (await clickAnyViewId(SEARCH_IDS)) return true;

  // Match search bar node directly from screen tree (handles "Ask Meta AI or Search")
  const searchNode = nodes.find((n) => {
    const vid = nodeViewId(n);
    const lbl = nodeLabelLower(n);
    return (
      SEARCH_IDS.some((id) => vid.includes(id.replace("com.whatsapp:id/", ""))) ||
      lbl.includes("ask meta ai or search") ||
      lbl === "search" ||
      lbl.includes("खोजें")
    );
  });
  if (searchNode) {
    console.log(`[recipe:whatsapp] Tapping search bar node "${nodeLabel(searchNode).slice(0, 32)}"`);
    const res = await tapNodeCenter(searchNode);
    if (res.ok) return true;
  }

  return clickButtonByText(SEARCH_LABELS, { skipEditable: false });
};

const openWhatsappAndChat = async (contactName, onProgress) => {
  if (!(await isAccessibilityEnabled())) {
    return fail("accessibility_check", "accessibility_disabled", "Please enable FlowOS Accessibility first.");
  }

  notify(onProgress, "WhatsApp khol rahi hoon");
  const launched = await launchAppByPackage(WHATSAPP_PKG);
  console.log(`[recipe:whatsapp] launchAppByPackage(${WHATSAPP_PKG})=${launched}`);
  if (!launched) return fail("launch_whatsapp", "app_not_installed", "Couldn't open WhatsApp.");

  // Observe WhatsApp home screen
  console.log("[recipe:whatsapp] Waiting 900ms for WhatsApp window...");
  await sleep(900);
  console.log("[recipe:whatsapp] Starting foreground poll loop");
  let nodes = [];
  for (let i = 1; i <= 6; i += 1) {
    nodes = await safeGetScreenTree(`fg_poll#${i}/6`, 2500);
    const inWa = nodes.some((n) => String(n?.packageName || "").startsWith(WHATSAPP_PKG) || nodeLabelLower(n).includes("ask meta ai") || nodeLabelLower(n).includes("chats"));
    console.log(`[recipe:whatsapp] fg_poll#${i}/6 inWhatsApp=${inWa}`);
    if (nodes.length > 0 && !isSafeScreen(nodes)) return fail("foreground_wait", "unsafe_screen", "Paused on sensitive screen.");
    if (inWa) break;
    await sleep(450);
  }

  // Fast Path: direct match on Chats list
  const direct = findBestChatRow(nodes, contactName);
  if (direct) {
    console.log(`[recipe:whatsapp] DIRECT HIT (${direct.matchType}): "${nodeLabel(direct.node).slice(0, 40)}"`);
    const tapped = await tapNodeCenter(direct.node);
    console.log(`[recipe:whatsapp] direct tap ok=${tapped.ok} at (${tapped.cx},${tapped.cy})`);
    if (tapped.ok) {
      await sleep(750);
      const verifyNodes = await observeTree("verify_chat_direct", 4, 450);
      if (isChatScreenReady(verifyNodes)) {
        notify(onProgress, "Chat mil gayi");
        return { ok: true, step: "chat_opened", nodes: verifyNodes };
      }
    }
  } else {
    console.log(`[recipe:whatsapp] "${contactName}" not visible on Chats list — falling back to search`);
  }

  // Fallback Path: tap search bar ("Ask Meta AI or Search" / "Search")
  const openedSearch = await tapSearchBar(nodes);
  console.log(`[recipe:whatsapp] tapSearchBar=${openedSearch}`);
  if (!openedSearch) return fail("open_search", "search_button_not_found", "Couldn't open WhatsApp search.");

  // Wait for EditText search input
  await sleep(500);
  let searchNodes = await observeTree("search_input", 4, 350);
  const editNode = searchNodes.find(isEditNode);
  console.log(`[recipe:whatsapp] search EditText found=${Boolean(editNode)}`);

  let typed = false;
  for (const id of SEARCH_INPUT_IDS) {
    if (await typeTextIntoTarget(contactName, id, { byViewId: true })) { typed = true; break; }
  }
  if (!typed) typed = await typeTextIntoTarget(contactName, "Ask Meta AI", { byViewId: false });
  if (!typed) typed = await typeTextIntoTarget(contactName, "Search", { byViewId: false });
  if (!typed && editNode) typed = await typeText(contactName);
  console.log(`[recipe:whatsapp] type contact "${contactName}" ok=${typed}`);
  if (!typed) return fail("type_contact", "search_input_not_found", `Couldn't search for ${contactName}.`);

  // Poll search results for contact row
  let resultMatch = null;
  for (let i = 1; i <= 6; i += 1) {
    await sleep(450);
    const resNodes = await safeGetScreenTree(`search_poll#${i}/6`, 2500);
    resultMatch = findBestChatRow(resNodes, contactName);
    if (resultMatch) break;
  }
  if (!resultMatch) return fail("select_chat", "contact_not_found", `Couldn't find "${contactName}" on WhatsApp.`);

  console.log(`[recipe:whatsapp] SEARCH HIT (${resultMatch.matchType}): "${nodeLabel(resultMatch.node).slice(0, 40)}"`);
  const tapRes = await tapNodeCenter(resultMatch.node);
  console.log(`[recipe:whatsapp] search tap ok=${tapRes.ok}`);
  if (!tapRes.ok && !(await clickButtonByText([contactName], { skipEditable: true }))) {
    return fail("select_chat", "tap_failed", `Found "${contactName}", couldn't open the chat.`);
  }

  await sleep(700);
  const chatNodes = await observeTree("verify_chat_search", 5, 450);
  if (!isChatScreenReady(chatNodes)) {
    return fail("verify_chat", "chat_not_loaded", `Tapped "${contactName}", but chat didn't load.`);
  }
  notify(onProgress, "Chat mil gayi");
  return { ok: true, step: "chat_opened", nodes: chatNodes };
};

/**
 * SEND_WHATSAPP: Observe → Act → Verify loop with live [recipe:whatsapp] logs
 * and optional onProgress(text) voice callback.
 */
export const runSendWhatsapp = async (params = {}, options = {}) => {
  try {
    const onProgress = options?.onProgress || params?.onProgress || null;
    const contactName = String(params.contactName || params.contact || "").trim();
    const message = String(params.message || params.text || "").trim();
    console.log(`[recipe:whatsapp] START SEND_WHATSAPP contact="${contactName}" len=${message.length}`);

    if (!contactName) return fail("validate", "missing_contact", "Please tell me who to message on WhatsApp.");
    if (!message) return fail("validate", "missing_message", "Please tell me what message to send.");

    const chatStep = await openWhatsappAndChat(contactName, onProgress);
    if (!chatStep.ok) return chatStep;

    notify(onProgress, "Message type kar rahi hoon");
    let typed = false;
    for (const id of CHAT_INPUT_IDS) {
      if (await typeTextIntoTarget(message, id, { byViewId: true })) { typed = true; break; }
    }
    if (!typed) typed = await typeTextIntoTarget(message, "Message", { byViewId: false });
    if (!typed) typed = await typeText(message);
    console.log(`[recipe:whatsapp] type message ok=${typed}`);
    if (!typed) return fail("type_message", "message_input_not_found", `Opened ${contactName}'s chat, couldn't find message box.`);

    // Verify text entered before tapping Send
    await sleep(400);
    const afterTypeNodes = await safeGetScreenTree("verify_text", 2500);
    const inputAfter = afterTypeNodes.find((n) => isEditNode(n) && nodeViewId(n).endsWith(":id/entry")) || afterTypeNodes.find(isEditNode);
    const enteredText = String(inputAfter?.text || "").trim();
    console.log(`[recipe:whatsapp] verify_text="${enteredText.slice(0, 40)}"`);
    if (!enteredText) {
      return fail("verify_text", "text_not_entered", "Message wasn't typed into the box.");
    }

    const sent = (await clickAnyViewId(SEND_BTN_IDS)) || (await clickButtonByText(["Send", "भेजें"], { skipEditable: true }));
    console.log(`[recipe:whatsapp] tap send ok=${sent}`);
    if (!sent) return fail("tap_send", "send_button_not_found", "Typed your message — tap Send to finish.");

    return succeed("sent", "Bhej diya", onProgress);
  } catch (err) {
    return fail("unhandled_error", err?.message || "unknown_error", "WhatsApp automation failed unexpectedly.");
  }
};

/**
 * CALL_WHATSAPP: Observe → Act → Verify loop for Video or Voice/Audio call.
 */
export const runCallWhatsapp = async (params = {}, options = {}) => {
  try {
    const onProgress = options?.onProgress || params?.onProgress || null;
    const contactName = String(params.contactName || params.contact || "").trim();
    const callType = String(params.callType || "audio").trim().toLowerCase() === "video" ? "video" : "audio";
    console.log(`[recipe:whatsapp] START CALL_WHATSAPP contact="${contactName}" type=${callType}`);

    if (!contactName) return fail("validate", "missing_contact", "Please tell me who to call on WhatsApp.");

    const chatStep = await openWhatsappAndChat(contactName, onProgress);
    if (!chatStep.ok) return chatStep;

    const targetIds = callType === "video" ? VIDEO_CALL_IDS : AUDIO_CALL_IDS;
    const targetLabels = callType === "video"
      ? ["Video call", "वीडियो कॉल"]
      : ["Voice call", "Audio call", "वॉइस कॉल"];

    const clicked = (await clickAnyViewId(targetIds)) || (await clickButtonByText(targetLabels, { skipEditable: true }));
    console.log(`[recipe:whatsapp] tap ${callType} call ok=${clicked}`);
    if (!clicked) return fail("tap_call", "call_button_not_found", `Opened ${contactName}'s chat, couldn't find ${callType} call button.`);

    return succeed("calling", `Starting WhatsApp ${callType} call with ${contactName}.`, onProgress);
  } catch (err) {
    return fail("unhandled_error", err?.message || "unknown_error", "WhatsApp call automation failed unexpectedly.");
  }
};
