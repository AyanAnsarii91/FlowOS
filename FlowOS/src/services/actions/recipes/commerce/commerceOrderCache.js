import { getRecentNotifications } from "../../../native/comms/notificationService";
import {
  drainBufferedNotificationEvents,
  getActiveNotifications,
} from "../../../native/comms/notificationActionsService";

const MAX_ORDERS = 30;
const orderCache = new Map();

const PLATFORM_RULES = [
  { key: "amazon", label: "Amazon", match: /amazon|in\.amazon\.mshop/i },
  { key: "flipkart", label: "Flipkart", match: /flipkart|ekart/i },
  { key: "myntra", label: "Myntra", match: /myntra/i },
  { key: "meesho", label: "Meesho", match: /meesho/i },
  { key: "ajio", label: "Ajio", match: /ajio/i },
  { key: "delhivery", label: "Delhivery", match: /delhivery/i },
  { key: "bluedart", label: "BlueDart", match: /blue\s*dart/i },
  { key: "ecomexpress", label: "Ecom Express", match: /ecom\s*express/i },
  { key: "shadowfax", label: "Shadowfax", match: /shadowfax/i },
  { key: "blinkit", label: "Blinkit", match: /blinkit/i },
  { key: "zepto", label: "Zepto", match: /zepto/i },
];

const ORDER_SIGNAL_RE = /\b(order|deliver|delivered|arriving|shipped|dispatched|out for delivery|packed|tracking|courier|shipment|refund|return|cancelled|canceled|eta|expected|package)\b/i;

const detectPlatform = (pkg = "", appLabel = "", text = "") => {
  const hay = `${pkg} ${appLabel} ${text}`;
  for (const rule of PLATFORM_RULES) {
    if (rule.match.test(hay)) return rule;
  }
  return null;
};

const detectStatus = (text = "") => {
  const t = text.toLowerCase();
  if (/\bdelivered\b/.test(t)) return "delivered";
  if (/\bout for delivery\b/.test(t)) return "out_for_delivery";
  if (/\b(cancel+ed)\b/.test(t)) return "cancelled";
  if (/\b(refund|returned|pickup complete)\b/.test(t)) return "returned";
  if (/\b(delayed|rescheduled)\b/.test(t)) return "delayed";
  if (/\b(shipped|dispatched|in transit|on the way)\b/.test(t)) return "shipped";
  if (/\b(packed|ready to ship)\b/.test(t)) return "packed";
  if (/\b(order confirmed|order placed|ordered|confirmed)\b/.test(t)) return "ordered";
  return "update";
};

const extractEta = (text = "") => {
  const patterns = [
    /\b(arriving\s+(?:today|tomorrow|by\s+[a-z0-9,\s]{3,20}))/i,
    /\b(expected\s+(?:today|tomorrow|by\s+[a-z0-9,\s]{3,20}))/i,
    /\b(delivery\s+(?:today|tomorrow|on\s+[a-z0-9,\s]{3,20}))/i,
    /\b(today|tomorrow)\b/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1].trim().replace(/[.,;]+$/, "");
  }
  return "";
};

const normalizeKey = (rec) =>
  `${rec.platformKey}|${rec.title.toLowerCase().slice(0, 40)}|${rec.status}|${rec.eta.toLowerCase()}`;

export const parseOrderNotification = (notif = {}) => {
  const pkg = String(notif.packageName || "");
  const appLabel = String(notif.appLabel || "");
  const title = String(notif.title || "").trim();
  const body = String(notif.text || "").trim();
  const combined = `${title} ${body}`.trim();
  if (!combined) return null;

  const platform = detectPlatform(pkg, appLabel, combined);
  if (!platform || !ORDER_SIGNAL_RE.test(combined)) return null;

  const updatedAt = Number(notif.timestamp || notif.ts || Date.now());
  const status = detectStatus(combined);
  const eta = extractEta(combined);
  const rec = {
    platformKey: platform.key,
    platform: platform.label,
    title: title || body.slice(0, 60),
    status,
    eta,
    updatedAt,
    rawText: combined.slice(0, 220),
  };
  rec.id = normalizeKey(rec);
  return rec;
};

export const ingestOrderNotifications = (notifications = []) => {
  let added = 0;
  for (const n of Array.isArray(notifications) ? notifications : []) {
    const parsed = parseOrderNotification(n);
    if (!parsed) continue;
    const existing = orderCache.get(parsed.id);
    if (!existing || parsed.updatedAt >= existing.updatedAt) {
      orderCache.set(parsed.id, parsed);
      added += 1;
    }
  }
  if (orderCache.size > MAX_ORDERS) {
    const sorted = [...orderCache.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_ORDERS);
    orderCache.clear();
    for (const item of sorted) orderCache.set(item.id, item);
  }
  return added;
};

/** Pulls active, buffered, and recent notifications safely (zero startup prompts). */
export const refreshOrderCache = async () => {
  const batch = [];
  try {
    const active = await getActiveNotifications(30);
    if (Array.isArray(active)) batch.push(...active);
  } catch { /* safe ignore */ }
  try {
    const buffered = await drainBufferedNotificationEvents();
    if (Array.isArray(buffered)) batch.push(...buffered);
  } catch { /* safe ignore */ }
  try {
    const recent = await getRecentNotifications({ limit: 30 });
    if (Array.isArray(recent)) batch.push(...recent);
  } catch { /* safe ignore */ }
  ingestOrderNotifications(batch);
  return getCachedOrders();
};

export const getCachedOrders = ({ platform = "", query = "", limit = 10 } = {}) => {
  const pNorm = String(platform || "").trim().toLowerCase();
  const qNorm = String(query || "").trim().toLowerCase();
  return [...orderCache.values()]
    .filter((o) => (!pNorm || o.platformKey.includes(pNorm) || o.platform.toLowerCase().includes(pNorm)))
    .filter((o) => (!qNorm || o.title.toLowerCase().includes(qNorm) || o.rawText.toLowerCase().includes(qNorm)))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, Math.max(1, limit));
};

export const clearOrderCache = () => {
  orderCache.clear();
};
