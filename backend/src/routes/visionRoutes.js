import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { describeScreenStatus, findMediaByThumbnails, locateTargetOnScreen } from "../services/visionService.js";
import { planNextVisualStep } from "../services/visualAgentStep.js";

const router = express.Router();

// Protect all vision endpoints with JWT auth and allow compressed JPEG base64 payloads
router.use(requireAuth);
router.use(express.json({ limit: "1mb" }));

/**
 * POST /api/vision/locate
 * Body: { imageBase64: string, instruction: string }
 * Returns: { ok, x, y, normalized: true, label, reason } or { ok: false, reason }
 */
router.post("/locate", async (req, res) => {
    const imageBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64.trim() : "";
    const instruction = typeof req.body?.instruction === "string" ? req.body.instruction.trim() : "";

    if (!imageBase64 || !instruction) {
        return res.status(400).json({
            ok: false,
            reason: "imageBase64 and instruction are required.",
        });
    }

    const result = await locateTargetOnScreen(imageBase64, instruction);
    return res.status(200).json(result);
});

/**
 * POST /api/vision/ask
 * Body: { imageBase64: string, question: string }
 * Returns: { ok: true, answer } or { ok: false, reason }
 */
router.post("/ask", async (req, res) => {
    const imageBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64.trim() : "";
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";

    if (!imageBase64 || !question) {
        return res.status(400).json({
            ok: false,
            reason: "imageBase64 and question are required.",
        });
    }

    const skipTts = Boolean(req.body?.skipTts);
    const includeTts = Boolean(req.body?.includeTts) && !skipTts;
    const replyLangOverride = req.body?.replyLangOverride === "en" ? "en" : null;
    const visionMode = typeof req.body?.visionMode === "string" ? req.body.visionMode.trim().slice(0, 32) : "screen";
    const result = await describeScreenStatus(imageBase64, question, { includeTts, skipTts, replyLangOverride, visionMode });
    return res.status(200).json(result);
});

/**
 * POST /api/vision/step
 * Body: { goal, imageBase64, uiTreeText?, foregroundPackage?, history?, stepIndex?, maxSteps?, language? }
 * Returns structured single-step action JSON for the closed-loop visual agent.
 */
router.post("/step", async (req, res) => {
    const goal = typeof req.body?.goal === "string" ? req.body.goal.trim() : "";
    const imageBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64.trim() : "";
    if (!goal || !imageBase64) {
        return res.status(400).json({ ok: false, reason: "goal and imageBase64 are required." });
    }
    const result = await planNextVisualStep({
        goal,
        imageBase64,
        uiTreeText: req.body?.uiTreeText,
        foregroundPackage: req.body?.foregroundPackage,
        history: req.body?.history,
        lastActionFailed: req.body?.lastActionFailed || null,
        stepIndex: req.body?.stepIndex,
        maxSteps: req.body?.maxSteps,
        language: req.body?.language,
    });
    return res.status(200).json(result);
});

/**
 * POST /api/media/find (mounted at /api/vision/media/find — zero extra route files!)
 * Body: { query: string, thumbnails: [{ index?, name?, base64 }] } (<= 12 items)
 */
router.post("/media/find", async (req, res) => {
    const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
    const thumbnails = Array.isArray(req.body?.thumbnails) ? req.body.thumbnails : [];
    if (!query || thumbnails.length === 0) {
        return res.status(400).json({ ok: false, matchIndex: -1, reason: "query and thumbnails are required." });
    }
    const result = await findMediaByThumbnails({ query, thumbnails });
    return res.status(200).json(result);
});

export default router;
