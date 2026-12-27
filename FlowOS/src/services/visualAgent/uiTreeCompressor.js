/**
 * Compresses Android Accessibility UI trees into compact indexed Set-of-Marks lines
 * for Gemini while retaining the exact-pixel nodeMap locally in JS (zero RN deps).
 */

const shortRole = (className = "") => {
  const s = String(className || "").toLowerCase();
  if (s.includes("button") || s.includes("imagebutton")) return "btn";
  if (s.includes("edittext") || s.includes("autocomplete")) return "input";
  if (s.includes("switch") || s.includes("toggle")) return "toggle";
  if (s.includes("checkbox")) return "chk";
  if (s.includes("recyclerview") || s.includes("scrollview") || s.includes("listview")) return "scroll";
  if (s.includes("textview")) return "txt";
  if (s.includes("imageview")) return "img";
  return "el";
};

const normCoord = (px, maxPx) => {
  const denom = Math.max(1, Number(maxPx) || 1);
  return Math.max(0, Math.min(1000, Math.round((Number(px) / denom) * 1000)));
};

const getNodeBounds = (n) => {
  const left = Number(n?.bounds?.left);
  const top = Number(n?.bounds?.top);
  const right = Number(n?.bounds?.right);
  const bottom = Number(n?.bounds?.bottom);
  if (![left, top, right, bottom].every(Number.isFinite)) return null;
  if (right <= left || bottom <= top) return null;
  const cx = Number.isFinite(Number(n?.cx)) && Number(n.cx) > 0
    ? Math.round(Number(n.cx))
    : Math.round((left + right) / 2);
  const cy = Number.isFinite(Number(n?.cy)) && Number(n.cy) > 0
    ? Math.round(Number(n.cy))
    : Math.round((top + bottom) / 2);
  return { left, top, right, bottom, w: right - left, h: bottom - top, cx, cy };
};

const hashString = (str = "") => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

/**
 * Compresses raw getScreenTreeJson() nodes into:
 *  - compactText: `[14] btn "Profile" @(850,930) click`
 *  - nodeMap: `{ [id]: { cx, cy, bounds, text, contentDescription, ... } }` (exact px!)
 *  - nodes: filtered normalized array for safety checks
 *  - foregroundPackage, screenSignature
 */
export const compressUiTree = (
  rawNodes = [],
  { screenWidthPx = 1080, screenHeightPx = 2400, maxNodes = 75 } = {}
) => {
  const list = Array.isArray(rawNodes) ? rawNodes : [];
  const sw = Math.max(1, Number(screenWidthPx) || 1080);
  const sh = Math.max(1, Number(screenHeightPx) || 2400);
  const cap = Math.max(10, Math.min(120, Number(maxNodes) || 75));

  const seenKeys = new Set();
  const pkgCounts = {};
  const candidates = [];

  for (const n of list) {
    if (!n || n.isVisibleToUser === false) continue;
    const b = getNodeBounds(n);
    if (!b) continue;
    // Skip nodes completely outside screen bounds
    if (b.right <= 0 || b.bottom <= 0 || b.left >= sw || b.top >= sh) continue;

    const text = String(n.text || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const desc = String(n.contentDescription || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const isInteractive = Boolean(n.isClickable || n.isEditable || n.isScrollable);
    if (!isInteractive && !text && !desc) continue;

    // Deduplicate identical overlapping wrappers
    const dedupeKey = `${text}|${desc}|${Math.round(b.cx / 12)}|${Math.round(b.cy / 12)}|${isInteractive ? 1 : 0}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const pkg = String(n.packageName || "").trim();
    if (pkg && pkg !== "com.android.systemui") {
      pkgCounts[pkg] = (pkgCounts[pkg] || 0) + 1;
    }

    const priority =
      (n.isEditable ? 4 : 0) +
      (n.isClickable ? 3 : 0) +
      (n.isScrollable ? 2 : 0) +
      (text || desc ? 1 : 0);

    candidates.push({
      priority,
      cx: b.cx,
      cy: b.cy,
      bounds: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
      text,
      contentDescription: desc,
      viewIdResourceName: String(n.viewIdResourceName || "").trim(),
      packageName: pkg,
      className: String(n.className || "").trim(),
      isClickable: Boolean(n.isClickable),
      isEditable: Boolean(n.isEditable),
      isScrollable: Boolean(n.isScrollable),
    });
  }

  candidates.sort((a, b) => b.priority - a.priority || a.cy - b.cy || a.cx - b.cx);
  const picked = candidates.slice(0, cap);

  const nodeMap = {};
  const lines = [];
  const sigParts = [];

  for (let i = 0; i < picked.length; i += 1) {
    const item = picked[i];
    nodeMap[i] = item;
    const role = shortRole(item.className);
    const label = (item.text || item.contentDescription || "").replace(/"/g, "'").slice(0, 48);
    const nx = normCoord(item.cx, sw);
    const ny = normCoord(item.cy, sh);
    const flags = [
      item.isClickable ? "click" : "",
      item.isEditable ? "edit" : "",
      item.isScrollable ? "scroll" : "",
    ].filter(Boolean).join(",");
    lines.push(`[${i}] ${role}${label ? ` "${label}"` : ""} @(${nx},${ny})${flags ? ` ${flags}` : ""}`);
    sigParts.push(`${role}:${label.slice(0, 18)}:${Math.round(nx / 25)}:${Math.round(ny / 25)}`);
  }

  let foregroundPackage = "";
  let bestCount = 0;
  for (const [pkg, count] of Object.entries(pkgCounts)) {
    if (count > bestCount) { bestCount = count; foregroundPackage = pkg; }
  }

  const screenSignature = hashString(`${foregroundPackage}|${picked.length}|${sigParts.join(";")}`);
  return {
    compactText: lines.join("\n"),
    nodeMap,
    nodes: picked,
    foregroundPackage,
    screenSignature,
  };
};

/**
 * Resolves exact screen-pixel tap target:
 * - tap_node: uses exact boundsInScreen center from local nodeMap (zero rounding drift!)
 * - tap_xy: scales clamped 0..1000 normalized coords to screenWidthPx x screenHeightPx
 */
export const resolveTargetPoint = (step = {}, nodeMap = {}, screenWidthPx = 1080, screenHeightPx = 2400) => {
  const sw = Math.max(1, Number(screenWidthPx) || 1080);
  const sh = Math.max(1, Number(screenHeightPx) || 2400);

  if (step?.action === "tap_node" && step.nodeId !== null && step.nodeId !== undefined) {
    const node = nodeMap?.[step.nodeId];
    if (node && Number.isFinite(node.cx) && Number.isFinite(node.cy)) {
      return {
        x: Math.max(0, Math.min(sw, Math.round(node.cx))),
        y: Math.max(0, Math.min(sh, Math.round(node.cy))),
        source: "node_exact",
        node,
      };
    }
  }

  const nx = Number(step?.x);
  const ny = Number(step?.y);
  if (Number.isFinite(nx) && Number.isFinite(ny)) {
    const clampedX = Math.max(0, Math.min(1000, nx));
    const clampedY = Math.max(0, Math.min(1000, ny));
    return {
      x: Math.round((clampedX / 1000) * sw),
      y: Math.round((clampedY / 1000) * sh),
      source: "norm_xy",
      node: null,
    };
  }
  return null;
};
