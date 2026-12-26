import { GoogleGenerativeAI } from "@google/generative-ai";
import { VOICE_MODEL_FALLBACK, VOICE_MODEL_PRIMARY } from "../config/aiModels.js";

const NARRATOR_MODELS = [VOICE_MODEL_PRIMARY, VOICE_MODEL_FALLBACK];
const NARRATOR_TIMEOUT_MS = 4500;

let cachedClient = null;
const getClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
    if (!cachedClient) cachedClient = new GoogleGenerativeAI(apiKey);
    return cachedClient;
};

const withTimeout = (promise, ms) => {
    let timer = null;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`narrator timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
    });
};

/**
 * Converts a structured action outcome fact into one short, natural spoken sentence
 * matching the exact language and tone of userTranscript.
 */
export const narrateOutcome = async ({ code, ok, context = {}, userTranscript = "" }) => {
    const cleanCode = String(code || "").trim();
    if (!cleanCode) return { ok: false, reason: "missing_code" };

    const prompt = [
        "You are FlowOS, a natural voice-first AI companion.",
        `User previously said: "${String(userTranscript || "").trim()}"`,
        `Action outcome fact: code=${cleanCode}, ok=${Boolean(ok)}, context=${JSON.stringify(context || {})}`,
        "Write ONE short, warm, conversational spoken sentence explaining this outcome to the user.",
        "Match the user's exact language and tone (English → crisp English; Hinglish/Hindi → natural Hinglish/Hindi).",
        "No markdown, no quotes, no jargon, no error codes, no robotic phrasing.",
    ].join("\n");

    const genAI = getClient();
    const models = [...new Set(NARRATOR_MODELS.map((m) => String(m || "").trim()).filter(Boolean))];
    let lastErr = null;

    for (const modelName of models) {
        try {
            const model = genAI.getGenerativeModel({
                model: modelName,
                generationConfig: { maxOutputTokens: 64, temperature: 0.35 },
            });
            const result = await withTimeout(model.generateContent(prompt), NARRATOR_TIMEOUT_MS);
            const sentence = String(result?.response?.text?.() || "").replace(/\s+/g, " ").trim();
            if (sentence) {
                console.log(`[narrator] code=${cleanCode} model=${modelName} ok=true`);
                return { ok: true, text: sentence };
            }
        } catch (err) {
            lastErr = err;
            console.warn(`[narrator] failed (${modelName}): ${err?.message}`);
        }
    }
    return { ok: false, reason: lastErr?.message || "narrator_failed" };
};
