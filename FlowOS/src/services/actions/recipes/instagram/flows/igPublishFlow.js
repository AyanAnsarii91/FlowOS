import { nativeDelay, typeText } from "../../../../native/system/accessibility/accessibilityService";
import { isSafeScreen } from "../../../recipeUtils";
import {
  ensureInstagramReady,
  fetchTree,
  findByLabels,
  finishIgHud,
  getCenter,
  isEditNode,
  norm,
  setIgHud,
  tapByLabelsOrVision,
  tapNode,
} from "../igTreeHelpers";

const CREATE_LABELS = ["create", "new post", "add", "बनाएं"];
const POST_MODE_LABELS = ["post", "पोस्ट"];
const REEL_MODE_LABELS = ["reel", "reels", "रील"];
const NEXT_LABELS = ["next", "continue", "आगे"];
const CAPTION_LABELS = ["write a caption", "caption", "कैप्शन"];
const LOCATION_LABELS = ["add location", "location", "स्थान जोड़ें"];
const SHARE_LABELS = ["share", "post", "publish", "साझा करें"];

/** Executes the final Share/Post tap only after explicit user confirmation. */
export const publishInstagramConfirmed = async ({ mode = "post", caption = "", location = "" } = {}) => {
  try {
    setIgHud("Publishing…");
    const nodes = await fetchTree();
    if (!isSafeScreen(nodes)) {
      finishIgHud("Paused");
      return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
    }

    const shared = await tapByLabelsOrVision(
      nodes,
      SHARE_LABELS,
      `the final blue ${mode === "reel" ? "Share" : "Share/Post"} button to publish on Instagram`
    );
    finishIgHud(shared.ok ? "Published" : "Share manually");
    return shared.ok
      ? { ok: true, code: "IG_PUBLISHED", context: { app: "Instagram", mode, captionPreview: caption.slice(0, 40), location } }
      : { ok: false, code: "IG_PUBLISH_ERROR", context: { app: "Instagram", mode, reason: "share_button_not_found" } };
  } catch (err) {
    finishIgHud("Failed");
    return { ok: false, code: "IG_PUBLISH_ERROR", context: { app: "Instagram", mode, reason: err?.message || "unknown_error" } };
  }
};

/**
 * Modular Instagram Post & Reel publish composer (Batch 4):
 * Create (+) → Post/Reel → media Next → caption → optional location →
 * ALWAYS pauses right before final Share/Post with waitingForConfirm: true.
 */
export const runIgPublishFlow = async (params = {}) => {
  const op = String(params.op || "publish_post").trim().toLowerCase();
  const mode = op === "publish_reel" ? "reel" : "post";
  const caption = String(params.caption || params.text || "").trim();
  const location = String(params.location || "").trim();

  try {
    setIgHud("Opening creator…");
    const ready = await ensureInstagramReady();
    if (!ready.ok) {
      finishIgHud("Failed");
      return ready;
    }
    if (ready.accessibilityOff) {
      return { ok: false, code: "ACCESSIBILITY_DISABLED", context: { app: "Instagram", op } };
    }

    // Step 1: Tap + / Create button dynamically
    let nodes = ready.nodes;
    const openedCreate = await tapByLabelsOrVision(
      nodes,
      CREATE_LABELS,
      "the plus (+) Create button in the Instagram navigation bar"
    );
    if (!openedCreate.ok) {
      finishIgHud("Not found");
      return { ok: false, code: "IG_PUBLISH_ERROR", context: { app: "Instagram", mode, reason: "create_button_not_found" } };
    }
    await nativeDelay(900);
    nodes = await fetchTree();
    if (!isSafeScreen(nodes)) {
      finishIgHud("Paused");
      return { ok: false, skipped: true, code: "PAUSED_SENSITIVE_SCREEN", context: { app: "Instagram" } };
    }

    // Step 2: Select Post or Reel mode
    const modeLabels = mode === "reel" ? REEL_MODE_LABELS : POST_MODE_LABELS;
    await tapByLabelsOrVision(
      nodes,
      modeLabels,
      `the ${mode === "reel" ? "REEL" : "POST"} mode tab in the Instagram creator`
    );
    await nativeDelay(750);
    nodes = await fetchTree();

    // Step 3: Advance through media picker / editor with Next (up to 2 steps)
    for (let i = 0; i < 2; i += 1) {
      const nextBtn = findByLabels(nodes, NEXT_LABELS);
      if (nextBtn && (await tapNode(nextBtn))) {
        await nativeDelay(850);
        nodes = await fetchTree();
        if (findByLabels(nodes, CAPTION_LABELS) || nodes.some((n) => isEditNode(n))) break;
      } else if (i === 0) {
        const vNext = await tapByLabelsOrVision(
          nodes,
          NEXT_LABELS,
          "the Next button on the Instagram media picker or editor"
        );
        if (vNext.ok) {
          await nativeDelay(850);
          nodes = await fetchTree();
        } else {
          break;
        }
      }
    }

    // Step 4: Enter caption if provided
    if (caption) {
      setIgHud("Adding caption…");
      let capEdit = nodes.find((n) => isEditNode(n) && getCenter(n));
      if (!capEdit) {
        await tapByLabelsOrVision(
          nodes,
          CAPTION_LABELS,
          "the Write a caption text input box on Instagram"
        );
        await nativeDelay(450);
        nodes = await fetchTree();
        capEdit = nodes.find((n) => isEditNode(n) && getCenter(n));
      }
      if (capEdit) await tapNode(capEdit);
      await nativeDelay(200);
      await typeText(caption);
      await nativeDelay(450);
      nodes = await fetchTree();
    }

    // Step 5: Tag optional location if provided
    if (location) {
      setIgHud("Tagging location…");
      const locOpened = await tapByLabelsOrVision(
        nodes,
        LOCATION_LABELS,
        "the Add location row on the Instagram post screen"
      );
      if (locOpened.ok) {
        await nativeDelay(600);
        nodes = await fetchTree();
        const locEdit = nodes.find((n) => isEditNode(n) && getCenter(n));
        if (locEdit) {
          await tapNode(locEdit);
          await nativeDelay(200);
          await typeText(location);
          await nativeDelay(750);
          nodes = await fetchTree();
          const q = norm(location);
          const pick = nodes.find((n) => !isEditNode(n) && getCenter(n) && norm(n.text || n.contentDescription).includes(q));
          if (pick) await tapNode(pick);
          await nativeDelay(550);
        }
      }
    }

    // Step 6: ALWAYS stop before final Share/Post and request confirmation
    setIgHud("Ready to share…", "idle", 4500);
    return {
      ok: true,
      waitingForConfirm: true,
      pendingType: "IG_PUBLISH",
      code: "IG_PUBLISH_CONFIRM_REQUIRED",
      context: { app: "Instagram", mode, caption, location },
    };
  } catch (err) {
    finishIgHud("Failed");
    console.warn("[recipe:instagram:publish] error:", err?.message || String(err));
    return { ok: false, code: "IG_PUBLISH_ERROR", context: { app: "Instagram", mode, reason: err?.message || "unknown_error" } };
  }
};
