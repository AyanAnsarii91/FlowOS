import { getScreenTree } from "../../native/system/accessibility/accessibilityService";
import { runGuidedFix } from "../guidedFixRunner";

const SETTINGS_PKG = "com.android.settings";

const findSearchBarCenter = async () => {
  const nodes = await getScreenTree();
  const bar = nodes.find((n) => {
    const lbl = `${n?.text || ""} ${n?.contentDescription || ""}`.toLowerCase();
    return n?.isEditable || lbl.includes("search settings") || lbl === "search";
  });
  if (!bar) return { text: "Search settings" };
  if (Number.isFinite(bar.cx) && Number.isFinite(bar.cy) && (bar.cx > 0 || bar.cy > 0)) {
    return { x: bar.cx, y: bar.cy, normalized: false, label: "Search settings" };
  }
  return { text: bar.text || "Search settings" };
};

/**
 * Guided Android Settings fixer:
 * Opens Settings → highlights & taps search → types keyword → opens matching row →
 * checks & toggles desiredState (ON/OFF) with verification and voice feedback.
 */
export const runSettingsGuidedFix = async ({
  keyword = "",
  desiredState = false,
  mode = "guided",
  lang = "hi-IN",
} = {}) => {
  const cleanKeyword = String(keyword || "").trim();
  if (!cleanKeyword) {
    return { ok: false, completedSteps: 0, totalSteps: 0, reason: "missing_keyword" };
  }

  const desiredLabel = desiredState ? "ON" : "OFF";
  const searchTarget = await findSearchBarCenter().catch(() => ({ text: "Search settings" }));

  const steps = [
    {
      op: "launch",
      packageName: SETTINGS_PKG,
      say: `Settings khol rahi hoon ${cleanKeyword} fix karne ke liye.`,
    },
    {
      op: "wait",
      ms: 700,
    },
    {
      op: "tap",
      ...searchTarget,
      say: "Search bar par tap kar rahi hoon.",
    },
    {
      op: "wait",
      ms: 450,
    },
    {
      op: "type",
      value: cleanKeyword,
      say: `${cleanKeyword} search kar rahi hoon.`,
    },
    {
      op: "wait",
      ms: 750,
    },
    {
      op: "tap",
      text: cleanKeyword,
      label: cleanKeyword,
      say: `${cleanKeyword} option khol rahi hoon.`,
    },
    {
      op: "wait",
      ms: 600,
    },
    {
      op: "checkToggle",
      match: cleanKeyword,
      desiredState: Boolean(desiredState),
      say: `Check kar rahi hoon ki ${cleanKeyword} ${desiredLabel} hai ya nahi.`,
    },
  ];

  return runGuidedFix(steps, {
    mode,
    title: `Fixing: ${cleanKeyword}`,
    lang,
  });
};
