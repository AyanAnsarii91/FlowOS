import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const BrowserNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowBrowser") : null;

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[BrowserService] native call error:", err?.message || String(err));
    return fallback;
  }
};

const normalizeUrl = (raw = "") => {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  return /^[a-z]+:\/\//i.test(clean) ? clean : `https://${clean}`;
};

/** Opens a URL in Chrome (or preferred package), falling back to the default browser. */
export const openUrl = async (url = "", { packageName = null } = {}) => {
  const normalized = normalizeUrl(url);
  if (!normalized) return { ok: false, reason: "empty_url" };
  if (BrowserNative?.openUrl) {
    return safeCall(
      () => BrowserNative.openUrl(normalized, packageName ? String(packageName) : null),
      { ok: false, reason: "error" }
    );
  }
  try {
    await Linking.openURL(normalized);
    return { ok: true, url: normalized, usedPackage: "linking" };
  } catch (err) {
    return { ok: false, reason: err?.message || "open_url_failed" };
  }
};

/** Launches Android web search (falls back to Google Search URL). */
export const searchWeb = async (query = "") => {
  const clean = String(query || "").trim();
  if (!clean) return { ok: false, reason: "empty_query" };
  if (BrowserNative?.searchWeb) {
    return safeCall(() => BrowserNative.searchWeb(clean), { ok: false, reason: "error" });
  }
  return openUrl(`https://www.google.com/search?q=${encodeURIComponent(clean)}`);
};

/** Opens Chrome shortcuts: "new_tab" | "downloads". */
export const openChromeShortcut = (target = "new_tab") =>
  BrowserNative?.openChromeShortcut
    ? safeCall(() => BrowserNative.openChromeShortcut(String(target)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
