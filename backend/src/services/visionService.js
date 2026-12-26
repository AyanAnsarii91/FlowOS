import { GoogleGenerativeAI } from "@google/generative-ai";
import { VISION_MODEL_FALLBACK, VISION_MODEL_PRIMARY } from "../config/aiModels.js";
import { runWithHedgedChain } from "./hedgedRunner.js";
import { createStepTimer } from "../utils/stepTimer.js";
import { synthesizeSpeechWithMeta } from "./ttsService.js";

const VISION_MODELS = [VISION_MODEL_PRIMARY, VISION_MODEL_FALLBACK];
const MODEL_TIMEOUT_MS = 6500;

let cachedClient = null;
const getClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not configured.");
    }
    if (!cachedClient) {
        cachedClient = new GoogleGenerativeAI(apiKey);
    }
    return cachedClient;
};

const stripDataUrlPrefix = (raw) =>
    String(raw || "")
        .trim()
        .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");

const withTimeout = (promise, ms, label) => {
    let timer = null;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
    });
};

const runVisionChain = async ({ base64, prompt, maxOutputTokens = 160, label }) => {
    const clean = stripDataUrlPrefix(base64);
    if (!clean) {
        throw new Error("imageBase64 is empty.");
    }
    const imgBytes = Math.round((clean.length * 3) / 4);
    const genAI = getClient();
    const models = [...new Set(VISION_MODELS.map((m) => String(m || "").trim()).filter(Boolean))];
    const { output, modelName, geminiMs } = await runWithHedgedChain({
        models,
        label: `vision-${label}`,
        timeoutsMs: [MODEL_TIMEOUT_MS, MODEL_TIMEOUT_MS],
        hedgeDelayMs: 2200,
        bytes: imgBytes,
        isFallbackError: () => true,
        withTimeout,
        fallbackChain: async () => { throw new Error("Vision chain exhausted"); },
        runner: async (mName, reqSignal) => {
            const model = genAI.getGenerativeModel({
                model: mName,
                generationConfig: { maxOutputTokens, temperature: 0.1 },
            });
            const result = await model.generateContent(
                [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: clean } }],
                reqSignal ? { signal: reqSignal } : undefined
            );
            const text = String(result?.response?.text?.() || "").trim();
            if (!text) throw new Error("Empty response from Gemini vision.");
            return text;
        },
    });
    return { text: output, modelName, ms: geminiMs, imgBytes };
};

const clamp01 = (val) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.min(1, Math.max(0, Number(n.toFixed(4))));
};

const parseLocateJson = (rawText) => {
    const cleaned = String(rawText || "")
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, reason: "invalid_json" };

    const parsed = JSON.parse(match[0]);
    if (!parsed || parsed.ok !== true) {
        return {
            ok: false,
            reason: String(parsed?.reason || "target_not_found").slice(0, 120),
        };
    }

    const x = clamp01(parsed.x);
    const y = clamp01(parsed.y);
    if (x === null || y === null) {
        return { ok: false, reason: "invalid_coordinates" };
    }

    return {
        ok: true,
        x,
        y,
        normalized: true,
        label: String(parsed.label || "").slice(0, 80),
        reason: String(parsed.reason || "located").slice(0, 120),
    };
};

/**
 * Locates a requested UI element on a JPEG screenshot and returns normalized 0..1 center coords.
 */
export const locateTargetOnScreen = async (base64, instruction) => {
    const cleanInstruction = String(instruction || "").trim();
    if (!base64 || !cleanInstruction) {
        return { ok: false, reason: "missing_inputs" };
    }

    const prompt = [
        "You are an Android UI element locator.",
        `Find the exact UI element matching: "${cleanInstruction}".`,
        "Ignore Sponsored/Ad sections unless explicitly requested.",
        "Return STRICT raw JSON only (no markdown, no explanation):",
        '{"ok":true|false,"x":<0..1 center X>,"y":<0..1 center Y>,"normalized":true,"label":"<short label>","reason":"<brief reason>"}',
        'If the element is not clearly visible, return {"ok":false,"x":0,"y":0,"normalized":true,"label":"","reason":"not_found"}.',
    ].join("\n");

    const timer = createStepTimer("vision:locate");
    try {
        const { text, modelName, ms, imgBytes } = await runVisionChain({
            base64,
            prompt,
            maxOutputTokens: 140,
            label: "locate",
        });
        const parsed = parseLocateJson(text);
        const parseMs = timer.mark().dt;
        console.log(`[vision:locate] model=${modelName} img_bytes=${imgBytes} llm_ms=${ms} parse_ms=${parseMs} total=${timer.elapsed()}ms ok=${Boolean(parsed?.ok)}`);
        return parsed;
    } catch (err) {
        return { ok: false, reason: err?.message || "vision_error" };
    }
};

/**
 * Answers a natural-language question about a JPEG screenshot in one concise spoken sentence.
 */
export const describeScreenStatus = async (base64, question, { includeTts = false, visionMode = "screen" } = {}) => {
    const cleanQuestion = String(question || "").trim();
    if (!base64 || !cleanQuestion) {
        return { ok: false, reason: "missing_inputs" };
    }

    const isCamera = String(visionMode || "").startsWith("camera");
    const camHint = isCamera
        ? "Note: this image is from the phone's live camera (may be rotated sideways 90°/270° — mentally read it upright and describe the real-world object, person, text, or scene clearly)."
        : "";
    const prompt = [
        "You are FlowOS, a concise voice-first AI companion.",
        `Source: ${visionMode}. ${camHint}`.trim(),
        `User question about this image: "${cleanQuestion}"`,
        isCamera
            ? "Answer directly in 1–2 short, natural Roman Hinglish sentences (e.g., 'Saamne ek coffee mug aur laptop dikh raha hai.', 'Tumhare haath mein phone charger hai.')."
            : "Answer directly in 1–2 short, natural Roman Hinglish sentences (e.g., 'Abhi WhatsApp khula hai.', 'Settings screen khuli hui hai.', 'Screen abhi black dikh rahi hai, sirf ek icon hai.').",
        "Rules: NO Devanagari script (use Roman Latin only so English-IN voice stays warm), NO markdown, NO bullets, NO emojis, NO robotic 'You are currently looking at...'.",
    ].join("\n");

    const timer = createStepTimer("vision:ask");
    try {
        const { text, modelName, ms, imgBytes } = await runVisionChain({
            base64,
            prompt,
            maxOutputTokens: 120,
            label: "ask",
        });
        const answer = text.replace(/\s+/g, " ").trim();
        const parseMs = timer.mark().dt;
        let audioBase64 = null;
        let lipSync = null;
        let ttsMs = 0;
        if (includeTts && answer) {
            try {
                const ttsRes = await synthesizeSpeechWithMeta(answer, "en", { action: "SCREEN_QUERY" });
                audioBase64 = ttsRes?.audioBase64 || null;
                lipSync = ttsRes?.lipSync || null;
                ttsMs = timer.mark().dt;
            } catch {
                ttsMs = timer.mark().dt;
            }
        }
        console.log(`[vision:ask] mode=${visionMode} model=${modelName} img_bytes=${imgBytes} llm_ms=${ms} parse_ms=${parseMs} tts_ms=${ttsMs} words=${lipSync?.wordBoundaries?.length || 0} total=${timer.elapsed()}ms`);
        return {
            ok: true,
            answer,
            audioBase64: audioBase64 || null,
            mimeType: audioBase64 ? "audio/mpeg" : null,
            lipSync,
            ttsMs,
        };
    } catch (err) {
        return { ok: false, reason: err?.message || "vision_error" };
    }
};
