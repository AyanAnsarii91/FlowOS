import { GoogleGenerativeAI } from "@google/generative-ai";
import { VISION_MODEL_FALLBACK, VISION_MODEL_PRIMARY } from "../config/aiModels.js";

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
    const genAI = getClient();
    const models = [...new Set(VISION_MODELS.map((m) => String(m || "").trim()).filter(Boolean))];
    let lastErr = null;

    for (const modelName of models) {
        const started = Date.now();
        try {
            const model = genAI.getGenerativeModel({
                model: modelName,
                generationConfig: { maxOutputTokens, temperature: 0.1 },
            });
            const result = await withTimeout(
                model.generateContent([
                    { text: prompt },
                    { inlineData: { mimeType: "image/jpeg", data: clean } },
                ]),
                MODEL_TIMEOUT_MS,
                `${label} (${modelName})`
            );
            const text = String(result?.response?.text?.() || "").trim();
            if (!text) throw new Error("Empty response from Gemini vision.");
            console.log(`[vision] ${label} model=${modelName} ms=${Date.now() - started}`);
            return { text, modelName, ms: Date.now() - started };
        } catch (err) {
            lastErr = err;
            console.warn(`[vision] ${label} failed (${modelName}): ${err?.message}`);
        }
    }
    throw lastErr || new Error("All vision models failed.");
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

    try {
        const { text } = await runVisionChain({
            base64,
            prompt,
            maxOutputTokens: 140,
            label: "locate",
        });
        return parseLocateJson(text);
    } catch (err) {
        return { ok: false, reason: err?.message || "vision_error" };
    }
};

/**
 * Answers a natural-language question about a JPEG screenshot in one concise spoken sentence.
 */
export const describeScreenStatus = async (base64, question) => {
    const cleanQuestion = String(question || "").trim();
    if (!base64 || !cleanQuestion) {
        return { ok: false, reason: "missing_inputs" };
    }

    const prompt = [
        "You are FlowOS, a concise voice-first AI companion.",
        `User question about this phone screenshot: "${cleanQuestion}"`,
        "Answer in ONE short, natural spoken sentence (no markdown, no bullets, no emojis).",
        "Match the user's language (English → crisp English; Hindi/Hinglish → natural Devanagari Hindi or Hinglish).",
    ].join("\n");

    try {
        const { text } = await runVisionChain({
            base64,
            prompt,
            maxOutputTokens: 120,
            label: "ask",
        });
        return { ok: true, answer: text.replace(/\s+/g, " ").trim() };
    } catch (err) {
        return { ok: false, reason: err?.message || "vision_error" };
    }
};
