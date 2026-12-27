import { Dimensions } from "react-native";
import { nativeDelay, tapAt, typeText } from "../../../../native/system/accessibility/accessibilityService";
import { getScreenSignature, isSafeScreen } from "../../../recipeUtils";
import {
  ensureInstagramReady,
  fetchTree,
  findByLabels,
  finishIgHud,
  getCenter,
  isEditNode,
  nodeLabel,
  norm,
  setIgHud,
  tapByLabelsOrVision,
  tapNode,
} from "../igTreeHelpers";

const STORY_LIKE_LABELS = ["like", "love", "पसंद करें"];
const STORY_REPLY_INPUT_LABELS = ["send message", "reply", "message", "संदेश भेजें"];
const STORY_SEND_LABELS = ["send", "bhejein", "भेजें"];
const STORY_LIKE_COOLDOWN_MS = 2000;
let lastStoryLikeAt = 0;

const findStoryTrayItem = (nodes, handle = "") => {
  const q = norm(handle).replace(/^@/, "");
  const candidates = nodes.filter((n) => {
    const c = getCenter(n);
    if (!c || c.cy > 620) return false;
    const lbl = norm(nodeLabel(n));
    return lbl.length > 0 && (lbl.includes("story") || lbl.includes("स्टोरी") || (q && lbl.includes(q)));
  });
  if (!candidates.length) return null;
  if (!q) return candidates[0];
  return (
    candidates.find((n) => norm(nodeLabel(n)).includes(q)) ||
    null
  );
};

/** Executes a user-confirmed Instagram Story reply dynamically. */
export const sendStoryReplyConfirmed = async ({ handle = "", replyText = "" } = {}) => {
  const text = String(replyText || "").trim();
  if (!text) return { ok: false, code: "STORY_ERROR", context: { app: "Instagram", reason: "empty_reply" } };

  try {
    setIgHud("Sending story reply…");
    let nodes = await fetchTree();
    if (!isSafeScreen(nodes)) {
      finishIgHud("Paused");
      return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
    }

    let edit = nodes.find((n) => isEditNode(n) && getCenter(n));
    if (!edit) {
      await tapByLabelsOrVision(
        nodes,
        STORY_REPLY_INPUT_LABELS,
        "the Send message reply input box at the bottom of the Instagram Story"
      );
      await nativeDelay(550);
      nodes = await fetchTree();
      edit = nodes.find((n) => isEditNode(n) && getCenter(n));
    }

    if (edit) await tapNode(edit);
    await nativeDelay(200);
    const typed = await typeText(text);
    if (!typed) {
      finishIgHud("Failed");
      return { ok: false, code: "STORY_ERROR", context: { app: "Instagram", handle, reason: "type_failed" } };
    }

    await nativeDelay(350);
    nodes = await fetchTree();
    const sent = await tapByLabelsOrVision(
      nodes,
      STORY_SEND_LABELS,
      "the Send button next to the Instagram Story reply input"
    );
    finishIgHud(sent.ok ? "Replied" : "Draft ready");
    return sent.ok
      ? { ok: true, code: "STORY_REPLIED", context: { app: "Instagram", handle, replyPreview: text.slice(0, 40) } }
      : { ok: false, code: "STORY_ERROR", context: { app: "Instagram", handle, reason: "send_button_not_found" } };
  } catch (err) {
    finishIgHud("Failed");
    return { ok: false, code: "STORY_ERROR", context: { app: "Instagram", reason: err?.message || "unknown_error" } };
  }
};

/**
 * Modular Instagram Stories flow (Batch 3):
 * story_open, story_next, story_prev, story_like (2s dedupe), story_reply (confirm-gated).
 */
export const runIgStoryFlow = async (params = {}) => {
  const op = String(params.op || "story_open").trim().toLowerCase();
  const handle = String(params.handle || params.username || "").trim();
  const replyText = String(params.replyText || params.message || params.text || "").trim();

  try {
    if (op === "story_reply") {
      if (!replyText) {
        return { ok: false, code: "STORY_ERROR", context: { app: "Instagram", handle, reason: "empty_reply" } };
      }
      setIgHud("Confirm reply…", "idle", 4000);
      return {
        ok: true,
        waitingForConfirm: true,
        pendingType: "IG_STORY_REPLY",
        code: "IG_STORY_REPLY_CONFIRM",
        context: { app: "Instagram", handle, replyText },
      };
    }

    setIgHud("Opening story…");
    const ready = await ensureInstagramReady();
    if (!ready.ok) {
      finishIgHud("Failed");
      return ready;
    }
    if (ready.accessibilityOff) {
      return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Instagram", op } };
    }

    const nodes = ready.nodes;
    const { width, height } = Dimensions.get("window");

    if (op === "story_open") {
      const beforeSig = getScreenSignature(nodes);
      const trayItem = findStoryTrayItem(nodes, handle);
      if (trayItem && (await tapNode(trayItem))) {
        await nativeDelay(700);
        const afterSig = getScreenSignature(await fetchTree());
        const changed = !beforeSig || !afterSig || afterSig !== beforeSig;
        finishIgHud(changed ? "Story opened" : "Unchanged");
        return changed
          ? { ok: true, code: "STORY_OPENED", context: { app: "Instagram", handle: handle || nodeLabel(trayItem).slice(0, 32) } }
          : { ok: false, code: "STORY_ERROR", context: { app: "Instagram", handle, reason: "screen_unchanged" } };
      }
      const fallback = await tapByLabelsOrVision(
        nodes,
        handle ? [handle, `${handle}'s story`] : ["story", "your story"],
        handle
          ? `the Instagram story avatar circle for ${handle} near the top`
          : "the first Instagram story circle in the top stories tray"
      );
      finishIgHud(fallback.ok ? "Story opened" : "Not found");
      return fallback.ok
        ? { ok: true, code: "STORY_OPENED", context: { app: "Instagram", handle, via: fallback.via } }
        : { ok: false, code: "STORY_ERROR", context: { app: "Instagram", handle, reason: "story_not_found" } };
    }

    if (op === "story_next" || op === "story_prev") {
      const isNext = op === "story_next";
      setIgHud(isNext ? "Next story…" : "Previous story…");
      const tx = Math.round(width * (isNext ? 0.86 : 0.14));
      const ty = Math.round(height * 0.5);
      const ok = await tapAt(tx, ty);
      finishIgHud(ok ? "Done" : "Failed");
      return {
        ok,
        code: ok ? (isNext ? "STORY_NEXT" : "STORY_PREV") : "STORY_ERROR",
        context: { app: "Instagram", op },
      };
    }

    if (op === "story_like") {
      if (Date.now() - lastStoryLikeAt < STORY_LIKE_COOLDOWN_MS) {
        return { ok: true, skipped: true, code: "STORY_LIKED", context: { app: "Instagram", skipped: true } };
      }
      setIgHud("Liking story…");
      const likeNode = findByLabels(nodes, STORY_LIKE_LABELS);
      const liked = likeNode
        ? { ok: await tapNode(likeNode), via: "tree" }
        : await tapByLabelsOrVision(nodes, STORY_LIKE_LABELS, "the heart Like button at the bottom right of the Instagram Story");
      finishIgHud(liked.ok ? "Liked" : "Not found");
      if (liked.ok) lastStoryLikeAt = Date.now();
      return liked.ok
        ? { ok: true, code: "STORY_LIKED", context: { app: "Instagram", via: liked.via } }
        : { ok: false, code: "STORY_ERROR", context: { app: "Instagram", reason: "like_not_found" } };
    }

    return { ok: false, code: "STORY_ERROR", context: { app: "Instagram", op, reason: "unsupported_op" } };
  } catch (err) {
    finishIgHud("Failed");
    return { ok: false, code: "STORY_ERROR", context: { app: "Instagram", reason: err?.message || "unknown_error" } };
  }
};
