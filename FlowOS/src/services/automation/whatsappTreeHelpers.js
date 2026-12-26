export const WHATSAPP_PKG = "com.whatsapp";
export const SEND_LABELS = ["send", "bhejein", "भेजें"];
export const SEARCH_LABELS = ["search", "ask meta ai", "खोजें"];

const CURRENT_CHAT_ALIASES = new Set([
  "chat",
  "this chat",
  "is chat",
  "same chat",
  "current chat",
  "here",
  "__current_chat__",
]);

const IGNORED_BANNER_PHRASES = [
  "end-to-end encrypted",
  "your chats and calls are private",
];

/** Returns true when the user refers to the currently open chat. */
export const isCurrentChatAlias = (name) => {
  const n = String(name || "").trim().toLowerCase();
  return !n || CURRENT_CHAT_ALIASES.has(n);
};

/** Normalizes text for fuzzy matching across Hindi/Hinglish/English (w -> v, lowercase). */
export const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/w/g, "v");

export const nodeText = (n) => String(n?.text || "").trim();
export const nodeDesc = (n) => String(n?.contentDescription || "").trim();
export const nodeLabel = (n) => `${nodeText(n)} ${nodeDesc(n)}`.trim();
const nodeClass = (n) => String(n?.className || "").toLowerCase();

export const isVisible = (n) => n && n.isVisibleToUser !== false;
const isImageNode = (n) => nodeClass(n).includes("imageview");
const isTextNode = (n) => nodeClass(n).includes("textview");
export const isEditNode = (n) => Boolean(n?.isEditable) || nodeClass(n).includes("edittext");

export const getCenter = (n) => {
  if (Number.isFinite(Number(n?.cx)) && Number.isFinite(Number(n?.cy))) {
    return { cx: Math.round(Number(n.cx)), cy: Math.round(Number(n.cy)) };
  }
  const b = n?.bounds;
  if (!b) return null;
  const cx = Math.round((Number(b.left) + Number(b.right)) / 2);
  const cy = Math.round((Number(b.top) + Number(b.bottom)) / 2);
  return Number.isFinite(cx) && Number.isFinite(cy) && cx > 0 && cy > 0 ? { cx, cy } : null;
};

const getTopY = (n) => {
  if (Number.isFinite(Number(n?.bounds?.top))) return Number(n.bounds.top);
  const c = getCenter(n);
  return c ? c.cy : Number.MAX_SAFE_INTEGER;
};

const getCenterY = (n) => {
  const c = getCenter(n);
  return c ? c.cy : 0;
};

export const isInWhatsapp = (nodes) =>
  nodes.some((n) => String(n?.packageName || "").toLowerCase().startsWith(WHATSAPP_PKG));

const isPreviewOrDraftText = (rawText) => {
  const s = String(rawText || "").trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (lower.startsWith("draft:") || lower.startsWith("you:") || lower.startsWith("typing")) return true;
  if (s.includes("\n")) return true;
  if (/^\w+\s*:/.test(s) && s.length > 16) return true;
  return false;
};

const phonNorm = (s) =>
  norm(s)
    .replace(/ph/g, "f")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ou|au/g, "o")
    .replace(/ch/g, "c")
    .replace(/^r/, "p");

/** Matches a contact/chat row while strictly skipping ImageView / avatar nodes, banners & previews. */
export const findContactRow = (nodes, contactName) => {
  const q = norm(contactName);
  const qPhon = phonNorm(contactName);
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  const lastTok = tokens.length > 1 ? tokens[tokens.length - 1] : "";
  if (!q) return null;

  const eligible = nodes.filter((n) => {
    if (!isVisible(n) || isImageNode(n) || isEditNode(n)) return false;
    const tRaw = nodeText(n);
    const dRaw = nodeDesc(n);
    if (isPreviewOrDraftText(tRaw) || isPreviewOrDraftText(dRaw)) return false;
    const rawLower = `${tRaw} ${dRaw}`.toLowerCase();
    if (IGNORED_BANNER_PHRASES.some((p) => rawLower.includes(p))) return false;
    if (rawLower.length > Math.max(48, q.length * 3)) return false;
    const lbl = norm(rawLower);
    return lbl.length > 0 && Boolean(getCenter(n));
  });

  const scoreMatch = (n) => {
    const t = norm(nodeText(n));
    const d = norm(nodeDesc(n));
    const lbl = `${t} ${d}`.trim();
    const isExact = t === q || d === q;
    const isPrefix = t.startsWith(q) || d.startsWith(q);
    const isPartial = lbl.includes(q);
    const tokenHits = tokens.filter((tk) => lbl.includes(tk)).length;
    const isPhonetic =
      (qPhon.length >= 4 && phonNorm(t).includes(qPhon)) ||
      (lastTok.length >= 4 && lbl.includes(lastTok));
    const isFuzzy =
      tokenHits === tokens.length ||
      (tokens.length > 1 && tokenHits >= 1 && tokens.some((tk) => tk.length >= 4 && lbl.includes(tk))) ||
      isPhonetic;
    if (!isExact && !isPrefix && !isPartial && !isFuzzy) return 0;
    let score = isExact ? 120 : isPrefix ? 95 : isPartial ? 70 : isPhonetic ? 55 : 40;
    if (isTextNode(n)) score += 20;
    if (nodeText(n).length > 0) score += 10;
    // Prefer concise contact titles over longer snippets
    score -= Math.min(25, Math.floor(Math.max(0, (t || d).length - q.length) / 2));
    return score;
  };

  let best = null;
  let bestScore = 0;
  for (const n of eligible) {
    const s = scoreMatch(n);
    if (s > bestScore) {
      bestScore = s;
      best = n;
    }
  }
  return best;
};

export const findEditable = (nodes) =>
  nodes.find((n) => isVisible(n) && isEditNode(n) && Boolean(getCenter(n))) || null;

export const findByLabels = (nodes, labels, { requireClickable = false } = {}) => {
  const normed = labels.map(norm);
  return (
    nodes.find((n) => {
      if (!isVisible(n) || isEditNode(n) || !getCenter(n)) return false;
      if (requireClickable && !n.isClickable) return false;
      const lbl = norm(nodeLabel(n));
      return lbl.length > 0 && normed.some((q) => lbl.includes(q));
    }) || null
  );
};

/** Prefers top-of-screen search bar nodes so "Ask Meta AI" chat rows aren't tapped. */
export const findSearchTrigger = (nodes) => {
  const matches = nodes.filter((n) => {
    if (!isVisible(n) || !getCenter(n)) return false;
    const lbl = norm(nodeLabel(n));
    return lbl.length > 0 && SEARCH_LABELS.some((q) => lbl.includes(q));
  });
  if (matches.length === 0) return null;
  matches.sort((a, b) => getTopY(a) - getTopY(b));
  return matches[0];
};

/** Finds clickable lower-screen Send button so message bubbles containing "send" are never tapped. */
export const findSendButton = (nodes) => {
  const normed = SEND_LABELS.map(norm);
  const candidates = nodes.filter((n) => {
    if (!isVisible(n) || isEditNode(n) || !n.isClickable || !getCenter(n)) return false;
    const t = norm(nodeText(n));
    const d = norm(nodeDesc(n));
    return normed.some((q) => t === q || d === q || t.includes(q) || d.includes(q));
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const aExact = normed.some((q) => norm(nodeText(a)) === q || norm(nodeDesc(a)) === q) ? 1 : 0;
    const bExact = normed.some((q) => norm(nodeText(b)) === q || norm(nodeDesc(b)) === q) ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return getCenterY(b) - getCenterY(a);
  });
  return candidates[0];
};
