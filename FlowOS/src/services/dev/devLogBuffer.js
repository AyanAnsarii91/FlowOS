/**
 * Lightweight in-memory ring buffer for live developer diagnostics logs.
 * Pure JS (safe to import in Node unit tests and React Native).
 * - Fixed 400-entry ring buffer (drops oldest automatically)
 * - Scrubs Bearer tokens, JWTs, API keys, passwords, and secrets before storage/export
 * - Auto-tags existing FlowOS log prefixes into filter categories
 * - Throttled subscriber notifications to avoid render jank
 */

export const MAX_DEV_LOGS = 400;
const MAX_LINE_CHARS = 1200;
const NOTIFY_THROTTLE_MS = 120;

let entries = [];
let nextId = 1;
let installed = false;
let notifyTimer = null;
const listeners = new Set();

const REDACT_PATTERNS = [
  { re: /Bearer\s+[A-Za-z0-9\-_.~+/=]+/gi, rep: "Bearer [REDACTED]" },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, rep: "[REDACTED_JWT]" },
  { re: /("(?:token|accessToken|refreshToken|apiKey|GEMINI_API_KEY|password|secret|authorization)"\s*:\s*")[^"]*(")/gi, rep: "$1[REDACTED]$2" },
  { re: /\b(apiKey|GEMINI_API_KEY|password|secret|token)=([^\s&"']+)/gi, rep: "$1=[REDACTED]" },
];

export const redactSecrets = (raw = "") => {
  let text = String(raw || "");
  for (const { re, rep } of REDACT_PATTERNS) {
    text = text.replace(re, rep);
  }
  if (text.length > MAX_LINE_CHARS) {
    text = `${text.slice(0, MAX_LINE_CHARS)}…[truncated]`;
  }
  return text;
};

export const classifyLogTag = (level = "log", text = "") => {
  if (level === "error") return "errors";
  const s = String(text || "");
  if (/\[(?:vision|recipe|exec:timing|action:timing|visual)/i.test(s)) return "vision";
  if (/\[(?:ws:|hybrid:voice|sherpa|mic\]|audio|wake\]|narrat|offline:|litert)/i.test(s)) return "voice";
  if (/\[(?:EmoteDiag|Avatar)/i.test(s)) return "emotes";
  if (/\[(?:calling|CallAgent)/i.test(s)) return "calling";
  if (/\[(?:config|overlay|native|Accessibility)/i.test(s)) return "native";
  if (level === "warn") return "errors";
  return "other";
};

const formatArg = (arg) => {
  if (typeof arg === "string") return arg;
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
};

const scheduleNotify = () => {
  if (notifyTimer || listeners.size === 0) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const snap = entries.slice();
    listeners.forEach((cb) => {
      try { cb(snap); } catch { /* ignore listener errors */ }
    });
  }, NOTIFY_THROTTLE_MS);
};

export const pushDevLog = (level = "log", args = []) => {
  const safeLevel = level === "error" || level === "warn" ? level : "log";
  const joined = Array.isArray(args) ? args.map(formatArg).join(" ") : formatArg(args);
  const text = redactSecrets(joined);
  const tag = classifyLogTag(safeLevel, text);
  entries.push({
    id: nextId++,
    ts: Date.now(),
    level: safeLevel,
    tag,
    text,
  });
  if (entries.length > MAX_DEV_LOGS) {
    entries = entries.slice(entries.length - MAX_DEV_LOGS);
  }
  scheduleNotify();
};

export const getDevLogs = () => entries.slice();

export const clearDevLogs = () => {
  entries = [];
  if (notifyTimer) {
    clearTimeout(notifyTimer);
    notifyTimer = null;
  }
  listeners.forEach((cb) => {
    try { cb([]); } catch { /* ignore */ }
  });
};

export const subscribeDevLogs = (listener) => {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const formatLogsForExport = (list = entries) =>
  (Array.isArray(list) ? list : [])
    .map((e) => {
      const time = new Date(e.ts || Date.now()).toISOString().slice(11, 23);
      return `[${time}] [${String(e.level || "log").toUpperCase()}] [${e.tag || "other"}] ${redactSecrets(e.text || "")}`;
    })
    .join("\n");

/**
 * Idempotently hooks console.log/warn/error and ErrorUtils.setGlobalHandler.
 * Always forwards cleanly to the original console & previous global error handler.
 */
export const installDevLogCapture = (targetConsole = console, errorUtilsObj = globalThis.ErrorUtils) => {
  if (installed) return false;
  installed = true;

  const origLog = targetConsole.log?.bind(targetConsole);
  const origWarn = targetConsole.warn?.bind(targetConsole);
  const origError = targetConsole.error?.bind(targetConsole);

  if (origLog) {
    targetConsole.log = (...args) => {
      pushDevLog("log", args);
      origLog(...args);
    };
  }
  if (origWarn) {
    targetConsole.warn = (...args) => {
      pushDevLog("warn", args);
      origWarn(...args);
    };
  }
  if (origError) {
    targetConsole.error = (...args) => {
      pushDevLog("error", args);
      origError(...args);
    };
  }

  if (errorUtilsObj?.getGlobalHandler && errorUtilsObj?.setGlobalHandler) {
    const prevHandler = errorUtilsObj.getGlobalHandler();
    errorUtilsObj.setGlobalHandler((err, isFatal) => {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      pushDevLog("error", [`[UncaughtJS fatal=${Boolean(isFatal)}] ${msg}`]);
      if (typeof prevHandler === "function") prevHandler(err, isFatal);
    });
  }

  return true;
};

/** Test-only helper to reset singleton state between unit tests. */
export const resetDevLogCaptureForTest = () => {
  installed = false;
  entries = [];
  nextId = 1;
  if (notifyTimer) {
    clearTimeout(notifyTimer);
    notifyTimer = null;
  }
  listeners.clear();
};
