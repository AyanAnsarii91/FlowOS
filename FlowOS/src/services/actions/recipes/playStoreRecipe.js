import { clickButtonByText, isEnabled as isAccessibilityEnabled } from "../../native/accessibilityService";
import { openUrlWithFallback, tapNodeCenter, waitForNode } from "../recipeUtils";

const findActionButton = (nodes, targets) =>
  nodes.find((n) => {
    if (!n || n.isEditable) return false;
    const text = `${n.text || ""} ${n.contentDescription || ""}`.trim().toLowerCase();
    return targets.some((t) => text === t || text.includes(t));
  }) || null;

/**
 * PLAYSTORE_INSTALL recipe: launch Play Store search → poll screen tree →
 * report Open/Update if already installed, or tap Install.
 */
export const runPlayStoreRecipe = async (params = {}) => {
  const appName = String(params.appName || params.query || "").trim();
  if (!appName) return { ok: false, message: "Please tell me which app to install." };

  const encoded = encodeURIComponent(appName);
  console.log(`[recipe:playstore] Searching "${appName}"`);
  const opened = await openUrlWithFallback(
    `market://search?q=${encoded}&c=apps`,
    `https://play.google.com/store/search?q=${encoded}&c=apps`
  );
  if (!opened) return { ok: false, message: "Couldn't open Play Store." };

  if (!(await isAccessibilityEnabled())) {
    return { ok: true, message: `Opened Play Store search for ${appName}.` };
  }

  const found = await waitForNode(
    (nodes) => findActionButton(nodes, ["install", "इंस्टॉल करें", "update", "open"]),
    { timeoutMs: 5500, intervalMs: 500 }
  );
  if (found.unsafe) return { ok: false, skipped: true, message: "Paused on sensitive screen." };

  if (found.node) {
    const label = `${found.node.text || found.node.contentDescription || ""}`.toLowerCase();
    if (label.includes("open")) {
      console.log("[recipe:playstore] Already installed (Open visible)");
      return { ok: true, skipped: true, message: `${appName} is already installed.` };
    }
    if (label.includes("update")) {
      console.log("[recipe:playstore] Update available");
      return { ok: true, skipped: true, message: `${appName} is installed and has an update available.` };
    }
    await tapNodeCenter(found.node);
    console.log("[recipe:playstore] Tapped Install button");
    return { ok: true, message: `Installing ${appName} from Play Store.` };
  }

  // Fallback: tap first app result matching name, then look for Install
  await clickButtonByText([appName], { skipEditable: true });
  const detail = await waitForNode(
    (nodes) => findActionButton(nodes, ["install", "इंस्टॉल करें", "open", "update"]),
    { timeoutMs: 3500, intervalMs: 450 }
  );
  if (detail.node) {
    await tapNodeCenter(detail.node);
    return { ok: true, message: `Opened ${appName} on Play Store.` };
  }
  return { ok: true, message: `Showing Play Store results for ${appName}.` };
};
