import {
  getScreenTree,
  isEnabled as isAccessibilityEnabled,
  tapAt,
} from "../../../native/system/accessibility/accessibilityService";
import { clearPendingInstall } from "./playStoreInstallRecipe";

const CANCEL_LABELS = ["cancel", "cancel all", "रद्द करें", "सभी को रद्द करें"];

const norm = (s) => String(s || "").trim().toLowerCase();
const nodeText = (n) => String(n?.text || "").trim();
const nodeDesc = (n) => String(n?.contentDescription || "").trim();
const isVisible = (n) => n && n.isVisibleToUser !== false;

const getCenter = (n) => {
  if (Number.isFinite(Number(n?.cx)) && Number.isFinite(Number(n?.cy))) {
    return { cx: Math.round(Number(n.cx)), cy: Math.round(Number(n.cy)) };
  }
  const b = n?.bounds;
  if (!b) return null;
  const cx = Math.round((Number(b.left) + Number(b.right)) / 2);
  const cy = Math.round((Number(b.top) + Number(b.bottom)) / 2);
  return Number.isFinite(cx) && Number.isFinite(cy) && cx > 0 && cy > 0 ? { cx, cy } : null;
};

const getTopY = (n) =>
  Number.isFinite(Number(n?.bounds?.top)) ? Number(n.bounds.top) : getCenter(n)?.cy || 0;

/**
 * PLAYSTORE_CANCEL recipe: taps an exact "Cancel" / "Cancel all" button on the visible screen.
 */
export const runPlayStoreCancel = async () => {
  try {
    if (!(await isAccessibilityEnabled())) {
      return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Play Store" } };
    }
    const raw = await getScreenTree();
    const nodes = Array.isArray(raw) ? raw.filter(isVisible) : [];
    const normed = CANCEL_LABELS.map(norm);

    const matches = nodes.filter((n) => {
      if (getTopY(n) < 160 || !getCenter(n)) return false;
      const t = norm(nodeText(n));
      const d = norm(nodeDesc(n));
      return normed.some((q) => t === q || d === q);
    });

    if (!matches.length) {
      console.log("[recipe:playstore:cancel] Cancel button not found");
      return { ok: false, code: "CANCEL_BUTTON_NOT_FOUND", context: { app: "Play Store" } };
    }

    matches.sort((a, b) => (b.isClickable ? 1 : 0) - (a.isClickable ? 1 : 0));
    const target = matches[0];
    const { cx, cy } = getCenter(target);
    const tapped = await tapAt(cx, cy);
    if (!tapped) {
      return { ok: false, code: "CANCEL_TAP_FAILED", context: { app: "Play Store" } };
    }

    clearPendingInstall();
    console.log(`[recipe:playstore:cancel] Tapped "${nodeText(target) || nodeDesc(target)}" at (${cx}, ${cy})`);
    return { ok: true, code: "INSTALL_CANCELLED", context: { app: "Play Store" } };
  } catch (err) {
    console.warn("[recipe:playstore:cancel] error:", err?.message || String(err));
    return { ok: false, code: "CANCEL_ERROR", context: { app: "Play Store" } };
  }
};
