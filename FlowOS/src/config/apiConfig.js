import { NativeModules, Platform } from "react-native";
import Constants from "expo-constants";

export const PROD_API_URL = "https://flowos-backend-2mt4.onrender.com";
const DEV_BACKEND_PORT = 5000;

const stripTrailingSlash = (url) => String(url || "").trim().replace(/\/+$/, "");

const extractDevHost = () => {
  const candidates = [
    Constants?.expoConfig?.hostUri,
    Constants?.manifest2?.extra?.expoGo?.debuggerHost,
    Constants?.manifest?.debuggerHost,
    NativeModules?.SourceCode?.scriptURL,
  ];
  for (const raw of candidates) {
    if (!raw || typeof raw !== "string") continue;
    const cleaned = raw.replace(/^https?:\/\//i, "").replace(/^exp:\/\//i, "").split("/")[0];
    const host = cleaned.split(":")[0].trim();
    if (host) return host;
  }
  return "";
};

/**
 * Pure resolution logic (exported for Node verification tests across all 3 modes).
 * Priority:
 * 1. Explicit override: EXPO_PUBLIC_API_URL
 * 2. Development (__DEV__ === true): dynamic LAN host -> 10.0.2.2 (Android) -> localhost
 * 3. Production (__DEV__ === false): strictly PROD_API_URL (never localhost/LAN)
 */
export const resolveBackendConfig = ({
  envUrl = process.env.EXPO_PUBLIC_API_URL,
  isDev = typeof __DEV__ !== "undefined" ? __DEV__ : false,
  hostUri = "",
  platform = Platform.OS,
} = {}) => {
  const override = stripTrailingSlash(envUrl);
  let mode = "production";
  let apiBase = PROD_API_URL;

  if (override) {
    mode = "override";
    apiBase = override;
  } else if (isDev) {
    mode = "development";
    const cleanedHost = String(hostUri || "")
      .replace(/^https?:\/\//i, "")
      .replace(/^exp:\/\//i, "")
      .split("/")[0]
      .split(":")[0]
      .trim();
    const isLoopback = !cleanedHost || cleanedHost === "localhost" || cleanedHost === "127.0.0.1";
    const finalHost = isLoopback ? (platform === "android" ? "10.0.2.2" : "localhost") : cleanedHost;
    apiBase = `http://${finalHost}:${DEV_BACKEND_PORT}`;
  } else {
    mode = "production";
    apiBase = PROD_API_URL;
  }

  const wsBase = apiBase.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
  return {
    ENV_MODE: mode,
    API_BASE_URL: apiBase,
    WS_BASE_URL: wsBase,
    LIVE_VOICE_WS_URL: `${wsBase}/ws/live-voice`,
    HEALTH_URL: `${apiBase}/health`,
  };
};

const resolved = resolveBackendConfig({
  hostUri: extractDevHost(),
  platform: Platform.OS,
});

export const ENV_MODE = resolved.ENV_MODE;
export const API_BASE_URL = resolved.API_BASE_URL;
export const WS_BASE_URL = resolved.WS_BASE_URL;
export const LIVE_VOICE_WS_URL = resolved.LIVE_VOICE_WS_URL;
export const HEALTH_URL = resolved.HEALTH_URL;

export const buildApiUrl = (path = "") => {
  const p = String(path || "").trim();
  if (!p) return API_BASE_URL;
  return `${API_BASE_URL}${p.startsWith("/") ? p : `/${p}`}`;
};

export const buildWsUrl = (path = "/ws/live-voice") => {
  const p = String(path || "").trim();
  if (!p) return WS_BASE_URL;
  return `${WS_BASE_URL}${p.startsWith("/") ? p : `/${p}`}`;
};

let warmUpStarted = false;

/**
 * Non-blocking fire-and-forget health check to wake sleeping Render instances.
 * Never throws or blocks UI / active voice sessions.
 */
export const warmUpBackend = ({ timeoutMs = 12000, force = false } = {}) => {
  if (warmUpStarted && !force) return;
  warmUpStarted = true;
  const startedAt = Date.now();
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  fetch(HEALTH_URL, { method: "GET", signal: controller?.signal })
    .then((res) => {
      const ms = Date.now() - startedAt;
      console.log(`[config] health=${res?.ok ? "ok" : "pending"} status=${res?.status ?? 0} ms=${ms}`);
    })
    .catch((err) => {
      const ms = Date.now() - startedAt;
      console.log(`[config] health=fail ms=${ms} reason=${err?.name || err?.message || "network"}`);
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
};

console.log(`[config] mode=${ENV_MODE} api=${API_BASE_URL} ws=${LIVE_VOICE_WS_URL}`);
