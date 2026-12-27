import {
  isEnabled as isAccessibilityEnabled,
  launchAppByPackage,
  nativeDelay,
  tapAt,
} from "../../../native/system/accessibility/accessibilityService";
import { findNodes } from "../../../native/system/accessibility/skydiveControlService";
import { launchGenericIntent } from "../../../native/system/accessibility/intentBridgeService";
import { showActionPauseBanner } from "../../../native/ui/annotationOverlayService";
import { setHudStatus } from "../../../hudBridge";
import { locateAndTap } from "../../../ai/visionClient";
import { getCachedOrders, refreshOrderCache } from "./commerceOrderCache";

const PLATFORMS = {
  amazon: {
    name: "Amazon",
    pkg: "in.amazon.mShop.android.shopping",
    searchUrl: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
    ordersUrl: "https://www.amazon.in/gp/your-account/order-history",
    cartUrl: "https://www.amazon.in/gp/cart/view.html",
  },
  flipkart: {
    name: "Flipkart",
    pkg: "com.flipkart.android",
    searchUrl: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
    ordersUrl: "https://www.flipkart.com/account/orders",
    cartUrl: "https://www.flipkart.com/viewcart",
  },
};

const NEVER_AUTO_TAP_RE = /\b(buy\s*now|place\s*(?:your\s*)?order|pay\s*now|proceed\s*to\s*(?:buy|pay|checkout)|upi|cvv|otp|net\s*banking|credit\s*card|debit\s*card)\b/i;
const ADD_CART_RE = /\badd\s+to\s+cart\b/i;
const IN_CART_RE = /\b(go\s+to\s+cart|added\s+to\s+cart|view\s+cart|in\s+cart)\b/i;
const SPONSORED_RE = /\b(sponsored|ad)\b/i;

const resolvePlatform = (raw = "") => {
  const norm = String(raw || "").trim().toLowerCase();
  if (norm.includes("flipkart")) return PLATFORMS.flipkart;
  return PLATFORMS.amazon;
};

const centerOf = (node) => {
  const b = node?.bounds;
  if (!b) return null;
  return { x: Math.round((b.left + b.right) / 2), y: Math.round((b.top + b.bottom) / 2) };
};

const extractRupeePrice = (nodes = []) => {
  for (const n of nodes) {
    const txt = `${n.text || ""} ${n.contentDescription || ""}`;
    const m = txt.match(/₹\s*([\d,]+)/);
    if (m?.[1]) {
      const val = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(val) && val > 0) return val;
    }
  }
  return null;
};

const openPlatformUrl = async (platform, url) => {
  const res = await launchGenericIntent({ action: "android.intent.action.VIEW", dataUri: url, packageName: platform.pkg });
  if (res?.ok) return true;
  return await launchAppByPackage(platform.pkg);
};

/** 1. GET_ORDER_STATUS: answers from cached notifications first; opens app only if missing. */
export const runGetOrderStatus = async (params = {}) => {
  const platformQuery = String(params.platform || "").trim();
  const query = String(params.query || params.item || "").trim();
  setHudStatus("Checking order updates…", "thinking", 2500);

  await refreshOrderCache();
  const matches = getCachedOrders({ platform: platformQuery, query, limit: 3 });

  if (matches.length > 0) {
    const top = matches[0];
    setHudStatus(`${top.platform}: ${top.status}`, "idle", 3000);
    return {
      ok: true,
      code: "ORDER_STATUS_FOUND",
      context: {
        platform: top.platform,
        title: top.title,
        status: top.status,
        eta: top.eta || null,
        totalMatches: matches.length,
        orders: matches.map((o) => ({ platform: o.platform, title: o.title, status: o.status, eta: o.eta })),
      },
    };
  }

  const platform = resolvePlatform(platformQuery);
  const opened = await openPlatformUrl(platform, platform.ordersUrl);
  return {
    ok: opened,
    code: opened ? "OPENED_ORDERS_SCREEN" : "ORDERS_APP_NOT_FOUND",
    context: { platform: platform.name, reason: "no_cached_notification" },
  };
};

/** 2. ADD_TO_CART: opens product search, checks variant/price, taps Add to Cart (vision fallback), verifies cart state. */
export const runAddToCart = async (params = {}) => {
  const query = String(params.query || params.item || params.product || "").trim();
  const platform = resolvePlatform(params.platform);
  const maxPrice = Number(params.maxPrice || params.expectedPrice || 0) || null;
  const variant = String(params.variant || "").trim().toLowerCase();

  if (!query) {
    return { ok: false, code: "MISSING_PRODUCT_QUERY", context: { platform: platform.name } };
  }

  setHudStatus(`Opening ${platform.name}…`, "thinking", 0);
  const opened = await openPlatformUrl(platform, platform.searchUrl(query));
  if (!opened) {
    return { ok: false, code: "COMMERCE_APP_NOT_FOUND", context: { platform: platform.name, query } };
  }

  if (!(await isAccessibilityEnabled())) {
    return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { platform: platform.name } };
  }

  await nativeDelay(1600);
  let nodes = await findNodes("", 60);

  // If on search results (no Add to Cart yet), open first organic matching product card
  const hasAddBtn = nodes.some((n) => ADD_CART_RE.test(`${n.text || ""} ${n.contentDescription || ""}`));
  if (!hasAddBtn && nodes.length > 0) {
    const qTok = query.toLowerCase().split(/\s+/)[0];
    const card = nodes.find((n) => {
      const label = `${n.text || ""} ${n.contentDescription || ""}`.trim();
      return label.length > 12 && !SPONSORED_RE.test(label) && !NEVER_AUTO_TAP_RE.test(label) && label.toLowerCase().includes(qTok);
    });
    const pt = centerOf(card);
    if (pt) {
      await tapAt(pt.x, pt.y);
      await nativeDelay(1800);
      nodes = await findNodes("", 60);
    }
  }

  // Variant / price mismatch confirmation guard
  if (nodes.length > 0) {
    const pageText = nodes.map((n) => `${n.text || ""} ${n.contentDescription || ""}`).join(" ").toLowerCase();
    const detectedPrice = extractRupeePrice(nodes);
    const priceMismatch = maxPrice && detectedPrice && detectedPrice > maxPrice;
    const variantMismatch = variant && !pageText.includes(variant);

    if (priceMismatch || variantMismatch) {
      await showActionPauseBanner(`Review ${priceMismatch ? `price ₹${detectedPrice}` : `variant "${variant}"`}`, 7000);
      return {
        ok: false,
        code: "CONFIRM_VARIANT_OR_PRICE",
        waitingForConfirm: true,
        context: { platform: platform.name, query, detectedPrice, maxPrice, variant: variant || null },
      };
    }
  }

  // Find safe Add to Cart button (never touch Buy Now / checkout / payment)
  let tapped = false;
  if (nodes.length > 0) {
    const addNode = nodes.find((n) => {
      const label = `${n.text || ""} ${n.contentDescription || ""}`;
      return ADD_CART_RE.test(label) && !NEVER_AUTO_TAP_RE.test(label);
    });
    const pt = centerOf(addNode);
    if (pt) {
      setHudStatus("Adding to cart…", "thinking", 2500);
      tapped = await tapAt(pt.x, pt.y);
    }
  }

  // Vision coordinate fallback when accessibility nodes are empty or miss custom button
  if (!tapped) {
    setHudStatus("Locating Add to Cart…", "thinking", 3000);
    const vis = await locateAndTap("Add to Cart button (ignore Buy Now, ads, and payment buttons)");
    tapped = Boolean(vis?.ok);
  }

  if (!tapped) {
    return { ok: false, code: "ADD_TO_CART_NOT_FOUND", context: { platform: platform.name, query } };
  }

  await nativeDelay(1200);
  const afterNodes = await findNodes("", 50);
  const verified = afterNodes.some((n) => IN_CART_RE.test(`${n.text || ""} ${n.contentDescription || ""}`));
  setHudStatus(verified ? "Added to cart" : "Tapped Add to Cart", "idle", 2500);

  return {
    ok: true,
    code: verified ? "ADDED_TO_CART" : "ADD_TO_CART_TAPPED",
    context: { platform: platform.name, query, verified },
  };
};

/** 3. CHECKOUT_GUARD: opens cart/checkout and pauses with banner — NEVER auto-taps Buy Now / Place Order / Payment. */
export const runCheckoutGuard = async (params = {}) => {
  const platform = resolvePlatform(params.platform);
  setHudStatus("Opening cart — pausing before payment", "idle", 4000);
  await openPlatformUrl(platform, platform.cartUrl);
  await nativeDelay(900);
  await showActionPauseBanner(`Checkout paused on ${platform.name} — review & pay manually`, 9000);
  return {
    ok: true,
    code: "CHECKOUT_PAUSED_FOR_USER",
    waitingForConfirm: true,
    context: { platform: platform.name },
  };
};
