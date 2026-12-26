import { Router } from "express";
import multer from "multer";

import {
    askAssistant,
    askAssistantAudio,
    handleProactiveCheckIn,
} from "../controllers/assistantController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { narrateOutcome } from "../services/outcomeNarrator.js";
import { synthesizeSpeechBase64 } from "../services/ttsService.js";

const router = Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
});

router.post("/", askAssistant);
router.post("/audio", upload.single("audio"), askAssistantAudio);
router.post("/proactive", handleProactiveCheckIn);

router.post("/narrate", requireAuth, async (req, res) => {
    const reqStart = Date.now();
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!code) {
        return res.status(400).json({ ok: false, reason: "code is required." });
    }
    const llmStart = Date.now();
    const result = await narrateOutcome({
        code,
        ok: Boolean(req.body?.ok),
        context: req.body?.context && typeof req.body.context === "object" ? req.body.context : {},
        userTranscript: typeof req.body?.userTranscript === "string" ? req.body.userTranscript : "",
    });
    const llmMs = Date.now() - llmStart;
    if (!result?.ok || !result?.text) {
        console.log(`[narrate:timing] code=${code} llm_ms=${llmMs} tts_ms=skip total_ms=${Date.now() - reqStart}`);
        return res.status(200).json({ ok: false, message: "", audioBase64: null, mimeType: null, reason: result?.reason || "narrator_failed" });
    }
    const ttsStart = Date.now();
    const audioBase64 = await synthesizeSpeechBase64(result.text);
    const ttsMs = Date.now() - ttsStart;
    console.log(`[narrate:timing] code=${code} llm_ms=${llmMs} tts_ms=${ttsMs} total_ms=${Date.now() - reqStart}`);
    return res.status(200).json({
        ok: true,
        message: result.text,
        text: result.text,
        audioBase64: audioBase64 || null,
        mimeType: audioBase64 ? "audio/mpeg" : null,
    });
});

export default router;
