/**
 * Repairs and parses structured JSON output from small quantized local LLMs
 * (strips markdown fences, trailing chatter, and validates allowed local actions).
 */
const ALLOWED_LOCAL_ACTIONS = new Set([
  "OPEN_APP",
  "RETURN_TO_FLOW",
  "SCROLL",
  "TAP_TEXT",
  "SYSTEM_ACTION",
  "MEDIA_CONTROL",
  "CAMERA_ACTION",
  "FILE_ACTION",
  "CONFIRM_ACTION",
  "CANCEL_ACTION",
  "PLAYSTORE_INSTALL",
  "PLAYSTORE_UPDATE_ALL",
  "PLAYSTORE_CANCEL",
  "SEND_WHATSAPP",
  "CALL_WHATSAPP",
  "INSTAGRAM_ACTION",
]);

const VALID_EMOTIONS = new Set(["neutral", "happy", "curious", "empathetic", "playful", "focused"]);

const stripFences = (raw) =>
  String(raw || "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

const normalizeAction = (action) => {
  if (!action || typeof action !== "object") return null;
  const rawType = String(action.type || action.action || "").trim().toUpperCase();
  if (!ALLOWED_LOCAL_ACTIONS.has(rawType)) return null;
  const payload =
    action.payload && typeof action.payload === "object"
      ? action.payload
      : action.params && typeof action.params === "object"
        ? action.params
        : {};
  return { type: rawType, payload };
};

export const parseLocalLlmOutput = (rawText) => {
  const cleaned = stripFences(rawText);
  if (!cleaned) {
    return { reply: "", emotion: "neutral", avatarAction: "none", action: null };
  }

  const tryObj = (str) => {
    const obj = JSON.parse(str);
    const reply = String(obj?.reply || "").trim();
    const rawEmotion = String(obj?.emotion || "neutral").trim().toLowerCase();
    return {
      reply: reply || cleaned,
      emotion: VALID_EMOTIONS.has(rawEmotion) ? rawEmotion : "neutral",
      avatarAction: String(obj?.avatarAction || "none").trim().toLowerCase(),
      action: normalizeAction(obj?.action),
    };
  };

  try {
    return tryObj(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return tryObj(cleaned.slice(start, end + 1));
      } catch {
        // Attempt simple repair for truncated reply-only JSON
        const replyMatch = cleaned.match(/"reply"\s*:\s*"([^"]*)/);
        if (replyMatch?.[1]) {
          return {
            reply: replyMatch[1].trim(),
            emotion: "neutral",
            avatarAction: "none",
            action: null,
          };
        }
      }
    }
    return {
      reply: cleaned.slice(0, 260),
      emotion: "neutral",
      avatarAction: "none",
      action: null,
    };
  }
};
