/**
 * Deterministic safety, privacy & confirmation gate for the cross-app visual agent.
 * Pure JS (zero LLM / RN deps) — never trusts the LLM alone for sensitive screens
 * or high-risk irreversible actions.
 */

const BLOCKED_PACKAGE_RE = /(?:com\.google\.android\.apps\.nbu\.paisa\.user|com\.phonepe\.app|net\.one97\.paytm|in\.org\.npci\.upiapp|com\.sbi\.|com\.snapwork\.hdfc|com\.csam\.icici|com\.axis\.mobile|com\.msf\.kbank|com\.dreamplug\.androidapp|com\.x8bit\.bitwarden|com\.agilebits\.onepassword|com\.google\.android\.apps\.authenticator2|com\.lastpass|com\.dashlane|com\.paytm|mobikwik|freecharge|amazonpay|sliceit|jupiter\.money|fi\.money|groww|zerodha)/i;

const SENSITIVE_FIELD_RE = /(?:password|passcode|mpin|upi[_ -]?pin|otp|one[_ -]?time[_ -]?password|cvv|cvc|security[_ -]?code|card[_ -]?number|debit[_ -]?card|credit[_ -]?card|aadhaar|aadhar|pan[_ -]?number|enter\s+pin|biometric|fingerprint|\bpin\b)/i;

const SENSITIVE_SETTINGS_RE = /\b(?:screen\s*lock|lock\s*screen|fingerprint|biometric|face\s*unlock|security\s*&\s*privacy|choose\s*a\s*pin|confirm\s*your\s*password)\b/i;

const HIGH_RISK_ACTION_RE = /\b(?:send|bhej|pay|transfer|buy|purchase|place\s*order|checkout|delete|remove|uninstall|erase|reset|deactivate|clear\s*all|allow\s*all|confirm\s*payment|factory\s*reset|format|sign\s*out|log\s*out)\b/i;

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

  const pkg = String(foregroundPackage || "").trim();
  if (pkg && BLOCKED_PACKAGE_RE.test(pkg)) {
    return {
      blocked: true,
      reason: "blocked_finance_or_auth_app",
      userMessage: "Banking, UPI, ya password app dikh raha hai — security ke liye main pause ho gaya.",
    };
  }

  const list = Array.isArray(nodes) ? nodes : [];
  let isSettingsLockScreen = false;
  for (const n of list) {
    if (!n) continue;
    const textBlob = `${n.text || ""} ${n.contentDescription || ""} ${n.viewIdResourceName || ""}`;
    if (pkg === "com.android.settings" && SENSITIVE_SETTINGS_RE.test(textBlob)) {
      isSettingsLockScreen = true;
      break;
    }
    if (n.isEditable && (SENSITIVE_FIELD_RE.test(textBlob) || /password|pin|otp|cvv/i.test(String(n.viewIdResourceName || "")))) {
      return {
        blocked: true,
        reason: "sensitive_input_field",
        userMessage: "Password, OTP, ya UPI PIN field dikh raha hai — security ke liye aap khud enter karein.",
      };
    }
    if (!n.isEditable && /\b(?:enter\s+(?:your\s+)?(?:upi\s*)?pin|enter\s+otp|enter\s+cvv|verify\s+it'?s\s+you)\b/i.test(textBlob)) {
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
    if (SENSITIVE_FIELD_RE.test(meta) || (n.isEditable && SENSITIVE_VALUE_RE.test(text))) {
      return { ...n, text: "[REDACTED]" };
    }
    return n;
  });

/**
 * Deterministic confirmation gate (runs IN ADDITION to LLM's needsConfirm flag).
 * Ensures Send / Pay / Delete / Uninstall / Buy NEVER execute silently!
 */
export const requiresActionConfirmation = (step = {}, targetNode = null) => {
  const action = String(step?.action || "").toLowerCase();
  if (action === "done" || action === "fail" || action === "wait" || action === "scroll" || action === "back" || action === "home") {
    return { needsConfirm: false, reason: "", spokenPrompt: "" };
  }

  if (action === "ask_confirm" || step?.needsConfirm === true) {
    const reason = String(step?.confirmReason || "sensitive_action").trim();
    return {
      needsConfirm: true,
      reason,
      spokenPrompt: step?.narration || "Kya main ye action confirm karoon?",
    };
  }

  const labelBlob = [
    targetNode?.text,
    targetNode?.contentDescription,
    targetNode?.viewIdResourceName,
    step?.text,
    step?.narration,
  ].filter(Boolean).join(" ");

  if (HIGH_RISK_ACTION_RE.test(labelBlob)) {
    const match = labelBlob.match(HIGH_RISK_ACTION_RE);
    const word = match ? match[0].toLowerCase() : "action";
    const targetLabel = String(targetNode?.text || targetNode?.contentDescription || word).trim().slice(0, 32);
    return {
      needsConfirm: true,
      reason: `high_risk_${word}`,
      spokenPrompt: `"${targetLabel}" tap karne se pehle confirm karein — kya main aage badhoon?`,
    };
  }

  return { needsConfirm: false, reason: "", spokenPrompt: "" };
};
