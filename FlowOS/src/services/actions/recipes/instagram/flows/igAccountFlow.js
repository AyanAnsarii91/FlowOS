import { nativeDelay } from "../../../../native/system/accessibility/accessibilityService";
import { isSafeScreen } from "../../../recipeUtils";
import {
  ensureInstagramReady,
  fetchTree,
  finishIgHud,
  getCenter,
  isEditNode,
  nodeLabel,
  norm,
  setIgHud,
  tapByLabelsOrVision,
  tapNode,
} from "../igTreeHelpers";

const PROFILE_TAB_LABELS = ["profile", "प्रोफ़ाइल"];
const SWITCH_ACCOUNT_LABELS = ["switch accounts", "accounts", "switch account"];

const findHandleNode = (nodes, rawHandle) => {
  const q = norm(rawHandle).replace(/^@/, "");
  if (!q) return null;
  const candidates = nodes.filter((n) => !isEditNode(n) && getCenter(n));
  return (
    candidates.find((n) => {
      const lbl = norm(nodeLabel(n)).replace(/^@/, "");
      return lbl === q;
    }) ||
    candidates.find((n) => norm(nodeLabel(n)).includes(q)) ||
    null
  );
};

const findSwitcherHeader = (nodes) =>
  nodes.find((n) => {
    const c = getCenter(n);
    if (!c || c.cy > 280 || isEditNode(n)) return false;
    const lbl = norm(nodeLabel(n));
    return lbl.length > 0 && (lbl.includes("switch") || lbl.includes("dropdown") || lbl.includes("account") || /^[a-z0-9._]{3,}$/.test(lbl));
  }) || null;

/**
 * Modular Instagram Account / ID switching flow (Batch 5):
 * Profile tab → open account switcher → fuzzy match @handle (+ Vision fallback) →
 * re-fetch UI tree to verify the active handle actually changed before succeeding.
 */
export const runIgAccountFlow = async (params = {}) => {
  const handle = String(params.handle || params.username || params.account || "")
    .trim()
    .replace(/^@/, "");

  if (!handle) {
    return {
      ok: false,
      code: "ACCOUNT_SWITCH_FAILED",
      context: { app: "Instagram", reason: "missing_handle" },
    };
  }

  try {
    setIgHud("Opening profile…");
    const ready = await ensureInstagramReady();
    if (!ready.ok) {
      finishIgHud("Failed");
      return ready;
    }
    if (ready.accessibilityOff) {
      return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Instagram", op: "switch_account" } };
    }

    // Step 1: Open Profile tab
    let nodes = ready.nodes;
    const openedProfile = await tapByLabelsOrVision(
      nodes,
      PROFILE_TAB_LABELS,
      "the Profile tab icon on the bottom right of Instagram"
    );
    if (!openedProfile.ok) {
      finishIgHud("Not found");
      return { ok: false, code: "ACCOUNT_SWITCH_FAILED", context: { app: "Instagram", handle, reason: "profile_tab_not_found" } };
    }
    await nativeDelay(800);
    nodes = await fetchTree();
    if (!isSafeScreen(nodes)) {
      finishIgHud("Paused");
      return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
    }

    // Step 2: Open account switcher sheet
    setIgHud("Switching account…");
    const header = findSwitcherHeader(nodes);
    if (header && (await tapNode(header))) {
      await nativeDelay(750);
    } else {
      await tapByLabelsOrVision(
        nodes,
        SWITCH_ACCOUNT_LABELS,
        "the username dropdown arrow at the top left of the Instagram profile to switch accounts"
      );
      await nativeDelay(750);
    }
    nodes = await fetchTree();

    // Step 3: Match and tap target account handle
    const targetNode = findHandleNode(nodes, handle);
    if (targetNode) {
      await tapNode(targetNode);
    } else {
      const vTap = await tapByLabelsOrVision(
        nodes,
        [handle, `@${handle}`],
        `the Instagram account row matching @${handle} inside the account switcher sheet`
      );
      if (!vTap.ok) {
        finishIgHud("Not found");
        return { ok: false, code: "ACCOUNT_SWITCH_FAILED", context: { app: "Instagram", handle, reason: "handle_not_found" } };
      }
    }

    // Step 4: Verify active handle changed after switching
    setIgHud("Verifying handle…");
    await nativeDelay(1100);
    nodes = await fetchTree();
    const verified = Boolean(findHandleNode(nodes, handle));
    finishIgHud(verified ? "Switched" : "Unverified");

    return verified
      ? { ok: true, code: "ACCOUNT_SWITCHED", context: { app: "Instagram", handle } }
      : { ok: false, code: "ACCOUNT_SWITCH_FAILED", context: { app: "Instagram", handle, reason: "verification_failed" } };
  } catch (err) {
    finishIgHud("Failed");
    console.warn("[recipe:instagram:account] error:", err?.message || String(err));
    return { ok: false, code: "ACCOUNT_SWITCH_FAILED", context: { app: "Instagram", handle, reason: err?.message || "unknown_error" } };
  }
};
