/**
 * Privacy filter & IST calendar bucketing for local Habit Learning.
 * Pure JS (zero RN/AsyncStorage deps) — excludes banking, UPI, wallets,
 * password managers, authenticators, incognito markers, system UI & FlowOS.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const BLOCKED_PACKAGE_RE = /(?:com\.ayan\.flowos|com\.android\.systemui|launcher|trebuchet|inputmethod|com\.google\.android\.apps\.nbu\.paisa\.user|com\.phonepe\.app|net\.one97\.paytm|in\.org\.npci\.upiapp|com\.sbi\.|com\.snapwork\.hdfc|com\.csam\.icici|com\.axis\.mobile|com\.msf\.kbank|com\.dreamplug\.androidapp|com\.x8bit\.bitwarden|com\.agilebits\.onepassword|com\.google\.android\.apps\.authenticator2|com\.lastpass|com\.dashlane|com\.paytm|mobikwik|freecharge|amazonpay|sliceit|jupiter\.money|fi\.money|groww|zerodha|incognito|private\s*browser|torproject|brave\.private)/i;

const BLOCKED_LABEL_RE = /\b(?:incognito|private\s*tab|bank|upi|gpay|google\s*pay|phonepe|paytm|cred|bitwarden|1password|authenticator|lastpass|dashlane|password|wallet|net\s*banking|flowos|settings|system\s*ui)\b/i;

export const isHabitAppExcluded = ({ packageName = "", appLabel = "" } = {}) => {
  const pkg = String(packageName || "").trim().toLowerCase();
  const lbl = String(appLabel || "").trim().toLowerCase();
  if (!pkg && !lbl) return true;
  if (pkg && BLOCKED_PACKAGE_RE.test(pkg)) return true;
  if (lbl && BLOCKED_LABEL_RE.test(lbl)) return true;
  return false;
};

export const normalizeHabitAppKey = (packageName = "", appLabel = "") => {
  const pkg = String(packageName || "").trim().toLowerCase();
  if (pkg) return pkg;
  return String(appLabel || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
};

export const deriveFriendlyLabel = (packageName = "", appLabel = "") => {
  const cleanLabel = String(appLabel || "").trim();
  if (cleanLabel) return cleanLabel.slice(0, 32);
  const pkg = String(packageName || "").trim();
  if (!pkg) return "App";
  const last = pkg.split(".").filter(Boolean).pop() || pkg;
  return (last.charAt(0).toUpperCase() + last.slice(1)).slice(0, 32);
};

/**
 * Deterministic Asia/Kolkata (IST, UTC+05:30) bucket calculation.
 * Returns { hourSlot: 0..23, dayType: "weekday"|"weekend", dayKey: "YYYY-MM-DD" }.
 */
export const getIstTimeBucket = (nowMs = Date.now()) => {
  const d = new Date(Number(nowMs) + IST_OFFSET_MS);
  const hourSlot = d.getUTCHours();
  const dow = d.getUTCDay(); // 0=Sun, 6=Sat
  const dayType = dow === 0 || dow === 6 ? "weekend" : "weekday";
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return { hourSlot, dayType, dayKey: `${y}-${m}-${day}` };
};
