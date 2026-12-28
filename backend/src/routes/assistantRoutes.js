import { Router } from "express";
import multer from "multer";

import {
    askAssistant,
    askAssistantAudio,
    handleProactiveCheckIn,
} from "../controllers/assistantController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { narrateOutcome } from "../services/outcomeNarrator.js";
import { synthesizeSpeechWithMeta } from "../services/ttsService.js";
import { generateCallTurnReply } from "../services/companion/callPersonaService.js";
import { createStepTimer } from "../utils/stepTimer.js";

const router = Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
});

router.post("/", askAssistant);
router.post("/audio", upload.single("audio"), askAssistantAudio);
router.post("/proactive", handleProactiveCheckIn);

router.post("/narrate", requireAuth, async (req, res) => {
    const timer = createStepTimer("narrate");
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const reqParseMs = timer.mark().dt;
    if (!code) {
        return res.status(400).json({ ok: false, reason: "code is required." });
    }
    const result = await narrateOutcome({
        code,
        ok: Boolean(req.body?.ok),
        context: req.body?.context && typeof req.body.context === "object" ? req.body.context : {},
        userTranscript: typeof req.body?.userTranscript === "string" ? req.body.userTranscript : "",
    });
    const llmMs = timer.mark().dt;
    if (!result?.ok || !result?.text) {
        console.log(`[narrate:timing] code=${code} req_parse_ms=${reqParseMs} llm_ms=${llmMs} tts_ms=0 encode_ms=0 res_bytes=0 dt=${llmMs}ms total=${timer.elapsed()}ms`);
        return res.status(200).json({ ok: false, message: "", audioBase64: null, mimeType: null, reason: result?.reason || "narrator_failed" });
    }
    const skipTts = Boolean(req.body?.skipTts);
    const ttsRes = skipTts ? null : await synthesizeSpeechWithMeta(result.text, undefined, { ok: Boolean(req.body?.ok), code });
    const ttsMs = skipTts ? 0 : timer.mark().dt;
    const payload = {
        ok: true,
        message: result.text,
        text: result.text,
        audioBase64: ttsRes?.audioBase64 || null,
        mimeType: ttsRes?.audioBase64 ? "audio/mpeg" : null,
        lipSync: ttsRes?.lipSync || null,
        ttsSkipped: skipTts,
    };
    const bodyStr = JSON.stringify(payload);
    const encodeMs = timer.mark().dt;
    console.log(
        `[narrate:timing] code=${code} req_parse_ms=${reqParseMs} llm_ms=${llmMs} tts_ms=${ttsMs}${skipTts ? " tts_skipped=true" : ""} encode_ms=${encodeMs} res_bytes=${Buffer.byteLength(bodyStr)} dt=${encodeMs}ms total=${timer.elapsed()}ms`
    );
    return res.status(200).type("application/json").send(bodyStr);
});

/**
 * POST /api/assistant/speak — Direct neural TTS for short visual-agent narration & confirm prompts.
 * Zero LLM hop, leaves outcomeNarrator.js untouched.
 */
router.post("/speak", requireAuth, async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text.replace(/\s+/g, " ").trim().slice(0, 220) : "";
    if (!text) return res.status(400).json({ ok: false, reason: "text is required." });
    try {
        const ttsRes = await synthesizeSpeechWithMeta(text, undefined, { action: "VISUAL_NARRATE" });
        return res.status(200).json({
            ok: Boolean(ttsRes?.audioBase64),
            text,
            audioBase64: ttsRes?.audioBase64 || null,
            mimeType: ttsRes?.audioBase64 ? "audio/mpeg" : null,
            lipSync: ttsRes?.lipSync || null,
        });
    } catch (err) {
        return res.status(200).json({ ok: false, text, audioBase64: null, reason: err?.message || "tts_error" });
    }
});

/**
 * POST /api/assistant/call-turn — Natural human-etiquette AI Calling Agent turn reply.
 */
router.post("/call-turn", requireAuth, async (req, res) => {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const result = await generateCallTurnReply({
            direction: body.direction === "outbound" ? "outbound" : "inbound",
            callerName: String(body.callerName || "Caller").slice(0, 80),
            userName: String(body.userName || req.user?.name || "Ayan").slice(0, 60),
            goal: String(body.goal || "").slice(0, 260),
            introTemplate: String(body.introTemplate || "").slice(0, 220),
            tone: String(body.tone || "warm").slice(0, 32),
            language: String(body.language || "hinglish").slice(0, 24),
            transcriptHistory: Array.isArray(body.transcriptHistory) ? body.transcriptHistory.slice(-12) : [],
            latestCallerText: String(body.latestCallerText || "").slice(0, 400),
            maxTurns: Math.max(2, Math.min(12, Number(body.maxTurns) || 8)),
        });
        return res.status(200).json(result);
    } catch (err) {
        return res.status(200).json({
            ok: false,
            reply: "Theek hai, main unhe bata dunga. Take care, bye!",
            shouldHangup: false,
            summaryBullet: "",
            reason: err?.message || "call_turn_error",
        });
    }
});

export default router;
