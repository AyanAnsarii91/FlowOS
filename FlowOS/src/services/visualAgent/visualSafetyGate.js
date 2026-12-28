/**
 * Deterministic safety, privacy & confirmation gate for the cross-app visual agent.
 * Pure JS (zero LLM / RN deps) — never trusts the LLM alone for sensitive screens
 * or high-risk irreversible actions.
 */

const BLOCKED_PACKAGE_RE = /(?:com\.google\.android\.apps\.nbu\.paisa\.user|com\.phonepe\.app|net\.one97\.paytm|in\.org\.npci\.upiapp|com\.fampay\.|com\.sbi\.|com\.snapwork\.hdfc|com\.csam\.icici|com\.axis\.mobile|com\.msf\.kbank|com\.dreamplug\.androidapp|com\.x8bit\.bitwarden|com\.agilebits\.onepassword|com\.google\.android\.apps\.authenticator2|com\.lastpass|com\.dashlane|com\.paytm|mobikwik|freecharge|amazonpay|sliceit|jupiter\.money|fi\.money|groww|zerodha)/i;

const STORE_BROWSER_LAUNCHER_RE = /(?:com\.android\.vending|com\.android\.chrome|com\.sec\.android\.app\.sbrowser|org\.mozilla\.firefox|com\.microsoft\.emmx|com\.opera\.browser|com\.brave\.browser|com\.android\.launcher|com\.oppo\.launcher|com\.coloros\.launcher)/i;

const SENSITIVE_FIELD_RE = /(?:password|passcode|mpin|upi[_ -]?pin|otp|one[_ -]?time[_ -]?password|cvv|cvc|security[_ -]?code|card[_ -]?number|debit[_ -]?card|credit[_ -]?card|enter\s+pin)/i;

const INTERACTIVE_PROMPT_RE = /\b(?:enter\s+(?:your\s+)?(?:upi\s*)?pin|enter\s+(?:6|4)[- ]digit\s+(?:otp|pin)|enter\s+otp|enter\s+cvv|verify\s+it'?s\s+you|confirm\s+upi\s+pin)\b/i;

const SENSITIVE_SETTINGS_RE = /\b(?:screen\s*lock|lock\s*screen|fingerprint|biometric|face\s*unlock|security\s*&\s*privacy|choose\s*a\s*pin|confirm\s*your\s*password)\b/i;

const IRREVERSIBLE_RISK_RE = /\b(?:pay|transfer|buy|purchase|place\s*order|checkout|permanent(?:ly)?\s*delete|delete|remove|uninstall|erase|reset|deactivate|clear\s*all|allow\s*all|confirm\s*payment|factory\s*reset|format|sign\s*out|log\s*out)\b/i;

const REVERSIBLE_TRASH_RE = /\b(?:move\s+to\s+trash|recycle\s*bin|\btrash\b|bin\s+mein)\b/i;
const PERMANENT_DELETE_RE = /\b(?:permanent(?:ly)?|empty\s+trash|erase|forever|wipe)\b/i;
const OVERLAY_SELF_LABEL_RE = /\b(?:live\s*[·•]\s*share|visual\s*task|camera\s*action|flowos|^stop$)\b/i;
const OVERLAY_USER_ALLOW_RE = /\b(?:stop\s+flow|close\s+flow|stop\s+sharing|band\s+karo|ruko)\b/i;

/**
 * Prevents FlowOS from tapping its own floating top overlay pill (e.g. "Stop" at y=154/2400).
 */
export const isOverlaySelfTap = ({
  yNorm01 = null,
  y1000 = null,
  label = "",
  targetPackage = "",
  goal = "",
  screenActive = false,
} = {}) => {
  if (String(targetPackage || "").toLowerCase() === "com.ayan.flowos") return true;
  if (OVERLAY_USER_ALLOW_RE.test(String(goal || ""))) return false;
  const lbl = String(label || "").trim();
  if (lbl && OVERLAY_SELF_LABEL_RE.test(lbl)) return true;
  if (!screenActive) return false;
  const normY = y1000 !== null && Number.isFinite(Number(y1000))
    ? Number(y1000)
    : (yNorm01 !== null && Number.isFinite(Number(yNorm01)) ? Math.round(Number(yNorm01) * 1000) : null);
  return normY !== null && normY >= 0 && normY <= 85;
};

const SEND_ACTION_RE = /\b(?:send|bhej|bhejo|reply)\b/i;
const EXPLICIT_SEND_GOAL_RE = /\b(?:send|bhej(?:\s*do|\s*de|\s*dena)?|bhejo|message\s+kar(?:\s*do)?|likh\s*kar\s*bhej)\b/i;
const AMBIGUOUS_SEND_ONLY_RE = /^(?:send|bhej(?:\s*do)?|bhejo|reply|reply\s+karo|message\s+bhejo|send\s+(?:a\s+)?message)[.!\s]*$/i;

/**
 * Returns true only when the user goal explicitly instructs sending AND includes
 * enough content/recipient words beyond a bare "send"/"reply" command.
 */
export const hasExplicitSendIntent = (goal = "") => {
  const clean = String(goal || "").trim();
  if (!clean || !EXPLICIT_SEND_GOAL_RE.test(clean)) return false;
  if (AMBIGUOUS_SEND_ONLY_RE.test(clean)) return false;
  const words = clean.split(/\s+/).filter((w) => w.length >= 2);
  return words.length >= 4;
};

const SENSITIVE_VALUE_RE = /(?:\b\d{4}[\s-]?\d{4}[\s-]?\d{4}(?:[\s-]?\d{4})?\b|\b\d{6}\b|\b\d{4}\b(?=\s*$))/;

/**
 * Checks whether the current foreground screen is sensitive/protected and must NOT
 * be uploaded to Gemini or automated without user takeover.
 */
export const checkSensitiveScreen = ({
  foregroundPackage = "",
  nodes = [],
  isBlankOrBlack = false,
} = {}) => {
  if (isBlankOrBlack) {
    return {
      blocked: true,
      reason: "flag_secure_or_blank",
      userMessage: "Protected or blank screen dikh rahi hai — security ke liye pause ho gaya.",
    };
  }

  const pkg = String(foregroundPackage || "").trim().toLowerCase();
  if (pkg && BLOCKED_PACKAGE_RE.test(pkg)) {
    return {
      blocked: true,
      reason: "blocked_finance_or_auth_app",
      userMessage: "Banking, UPI, ya password app dikh raha hai — security ke liye main pause ho gaya.",
    };
  }

  const isStoreBrowserOrLauncher = Boolean(pkg && STORE_BROWSER_LAUNCHER_RE.test(pkg));
  const list = Array.isArray(nodes) ? nodes : [];
  let isSettingsLockScreen = false;
  for (const n of list) {
    if (!n) continue;
    const textBlob = `${n.text || ""} ${n.contentDescription || n.contentDesc || ""} ${n.hintText || ""} ${n.viewIdResourceName || ""}`;
    if (pkg === "com.android.settings" && SENSITIVE_SETTINGS_RE.test(textBlob)) {
      isSettingsLockScreen = true;
      break;
    }
    if (n.isPassword === true) {
      return {
        blocked: true,
        reason: "password_field_flag",
        userMessage: "Password input field dikh raha hai — security ke liye aap khud enter karein.",
      };
    }
    // Inside Play Store / Browser / Launcher, IGNORE marketing/app-title substrings ("UPI", "Wallet", "Bank", "Loan")!
    // Only block on real interactive editable OTP/PIN/CVV fields or explicit verification prompts.
    if (n.isEditable && (SENSITIVE_FIELD_RE.test(textBlob) || /password|otp|cvv|mpin|upi_pin/i.test(String(n.viewIdResourceName || "")))) {
      return {
        blocked: true,
        reason: "sensitive_input_field",
        userMessage: "Password, OTP, ya UPI PIN field dikh raha hai — security ke liye aap khud enter karein.",
      };
    }
    if (!isStoreBrowserOrLauncher && !n.isEditable && INTERACTIVE_PROMPT_RE.test(textBlob)) {
      return {
        blocked: true,
        reason: "sensitive_prompt_screen",
        userMessage: "Sensitive verification screen dikh rahi hai — security ke liye main pause ho gaya.",
      };
    }
  }

  if (isSettingsLockScreen) {
    return {
      blocked: true,
      reason: "settings_security_screen",
      userMessage: "Security ya lock screen setting khuli hai — main pause ho gaya.",
    };
  }

  return { blocked: false, reason: "safe", userMessage: "" };
};

/**
 * Redacts text inside likely password/OTP/card nodes before sending compactText to Gemini.
 */
export const redactSensitiveNodes = (nodes = []) =>
  (Array.isArray(nodes) ? nodes : []).map((n) => {
    if (!n) return n;
    const meta = `${n.contentDescription || ""} ${n.viewIdResourceName || ""}`;
    const text = String(n.text || "");
    if (n.isPassword === true || SENSITIVE_FIELD_RE.test(meta) || (n.isEditable && SENSITIVE_VALUE_RE.test(text))) {
      return { ...n, text: "[REDACTED]" };
    }
    return n;
  });

/**
 * Deterministic confirmation gate (runs IN ADDITION to LLM's needsConfirm flag).
 * - Pay / Transfer / Buy / Delete / Uninstall / Reset ALWAYS require confirmation.
 * - Send auto-executes ONLY when autoSendExplicitMessage=true AND goal explicitly
 *   names the send intent + content (ambiguous sends still prompt).
 */
export const hasExplicitTrashIntent = (goal = "") => {
  const clean = String(goal || "").trim();
  if (!clean) return false;
  return REVERSIBLE_TRASH_RE.test(clean) && !PERMANENT_DELETE_RE.test(clean);
};

export const requiresActionConfirmation = (
  step = {},
  targetNode = null,
  { goal = "", autoSendExplicitMessage = true, confirmReversibleTrash = false } = {}
) => {
  const action = String(step?.action || "").toLowerCase();
  if (action === "done" || action === "fail" || action === "wait" || action === "scroll" || action === "back" || action === "home") {
    return { needsConfirm: false, reason: "", spokenPrompt: "" };
  }

  const labelBlob = [
    targetNode?.text,
    targetNode?.contentDescription,
    targetNode?.viewIdResourceName,
    step?.text,
    step?.narration,
  ].filter(Boolean).join(" ");

  // Smart reversible Trash policy: explicit Trash/Recycle Bin request executes directly unless disabled
  const isReversibleTrashStep =
    REVERSIBLE_TRASH_RE.test(labelBlob) &&
    !PERMANENT_DELETE_RE.test(labelBlob) &&
    !PERMANENT_DELETE_RE.test(String(goal || ""));
  if (isReversibleTrashStep && !confirmReversibleTrash && hasExplicitTrashIntent(goal)) {
    return { needsConfirm: false, reason: "reversible_trash_explicit", spokenPrompt: "" };
  }

  if (IRREVERSIBLE_RISK_RE.test(labelBlob) || (isReversibleTrashStep && confirmReversibleTrash)) {
    const match = labelBlob.match(IRREVERSIBLE_RISK_RE);
    const word = match ? match[0].toLowerCase() : "action";
    const targetLabel = String(targetNode?.text || targetNode?.contentDescription || word).trim().slice(0, 32);
    return {
      needsConfirm: true,
      reason: `high_risk_${word}`,
      spokenPrompt: `"${targetLabel}" tap karne se pehle confirm karein — kya main aage badhoon?`,
    };
  }

  const isSendStep = SEND_ACTION_RE.test(labelBlob);
  const explicitSendOk = autoSendExplicitMessage && isSendStep && hasExplicitSendIntent(goal);

  if (action === "ask_confirm" || (step?.needsConfirm === true && !explicitSendOk)) {
    const reason = String(step?.confirmReason || "sensitive_action").trim();
    return {
      needsConfirm: true,
      reason,
      spokenPrompt: step?.narration || "Kya main ye action confirm karoon?",
    };
  }

  if (isSendStep && !explicitSendOk) {
    const targetLabel = String(targetNode?.text || targetNode?.contentDescription || "Send").trim().slice(0, 32);
    return {
      needsConfirm: true,
      reason: "high_risk_send",
      spokenPrompt: `"${targetLabel}" tap karne se pehle confirm karein — kya main send karoon?`,
    };
  }

  return { needsConfirm: false, reason: "", spokenPrompt: "" };
};
