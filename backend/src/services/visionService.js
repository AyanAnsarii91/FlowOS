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

const EDGE_ALLOWED_RE = /\b(?:settings|back|home|recents|nav|bar|tab|bottom|top|status|menu|profile)\b/i;

/**
 * Pure parser for /api/vision/locate (exported for unit tests).
 * Enforces unambiguous 0..1000 integer coordinate space (matching visualAgentStep.js),
 * rejects silent clamps of out-of-range values, and rejects dead-edge coordinates
 * (y >= 985 or y <= 15) unless the instruction explicitly targets a bar/edge item.
 */
export const parseLocateJson = (rawText, instruction = "") => {
    const cleaned = String(rawText || "")
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, reason: "invalid_json" };

    let parsed = null;
    try { parsed = JSON.parse(match[0]); } catch { return { ok: false, reason: "invalid_json" }; }
    if (!parsed || parsed.ok !== true) {
        return {
            ok: false,
            reason: String(parsed?.reason || "target_not_found").slice(0, 120),
        };
    }

    const rawX = Number(parsed.x);
    const rawY = Number(parsed.y);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
        return { ok: false, reason: "invalid_coordinates" };
    }

    // Detect legacy 0..1 float ONLY if explicitly marked AND both strictly inside [0, 1]
    const isFloat01 = parsed.scale !== 1000 && rawX >= 0 && rawX <= 1 && rawY >= 0 && rawY <= 1 && (rawX % 1 !== 0 || rawY % 1 !== 0);
    const x1000 = isFloat01 ? Math.round(rawX * 1000) : Math.round(rawX);
    const y1000 = isFloat01 ? Math.round(rawY * 1000) : Math.round(rawY);

    // Reject out-of-range values instead of silently clamping y=380 -> 1.000!
    if (x1000 < 0 || x1000 > 1000 || y1000 < 0 || y1000 > 1000) {
        return { ok: false, reason: `coords_out_of_range_${x1000}_${y1000}` };
    }

    // Guard against bogus bottom/top dead-edge taps unless explicitly requested
    const edgeOk = EDGE_ALLOWED_RE.test(String(instruction || "")) || EDGE_ALLOWED_RE.test(String(parsed.label || ""));
    if (!edgeOk && (y1000 >= 985 || y1000 <= 15)) {
        return { ok: false, reason: `dead_edge_rejected_y${y1000}` };
    }

    return {
        ok: true,
        x: Number((x1000 / 1000).toFixed(4)),
        y: Number((y1000 / 1000).toFixed(4)),
        x1000,
        y1000,
        normalized: true,
        scale: 1000,
        label: String(parsed.label || "").slice(0, 80),
        reason: String(parsed.reason || "located").slice(0, 120),
    };
};

/**
 * Locates a requested UI element on a JPEG screenshot using unambiguous 0..1000 integer coords.
 */
export const locateTargetOnScreen = async (base64, instruction) => {
    const cleanInstruction = String(instruction || "").trim();
    if (!base64 || !cleanInstruction) {
        return { ok: false, reason: "missing_inputs" };
    }

    const prompt = [
        "You are an Android UI element locator.",
        `Find the exact UI element matching: "${cleanInstruction}".`,
        "Use a 0..1000 integer coordinate grid (x=0 left, x=1000 right, y=0 top, y=1000 bottom). Ignore Sponsored/Ad sections unless asked.",
        "Return STRICT raw JSON only (no markdown):",
        '{"ok":true|false,"x":<0..1000 integer>,"y":<0..1000 integer>,"scale":1000,"label":"<short label>","reason":"<brief reason>"}',
        'If not clearly visible, return {"ok":false,"x":0,"y":0,"scale":1000,"label":"","reason":"not_found"}.',
    ].join("\n");

    const timer = createStepTimer("vision:locate");
    try {
        const { text, modelName, ms, imgBytes } = await runVisionChain({
            base64,
            prompt,
            maxOutputTokens: 140,
            label: "locate",
        });
        const parsed = parseLocateJson(text, cleanInstruction);
        const parseMs = timer.mark().dt;
        console.log(`[vision:locate] model=${modelName} img_bytes=${imgBytes} llm_ms=${ms} parse_ms=${parseMs} total=${timer.elapsed()}ms ok=${Boolean(parsed?.ok)}${parsed?.reason ? ` reason=${parsed.reason}` : ""}`);
        return parsed;
    } catch (err) {
        return { ok: false, reason: err?.message || "vision_error" };
    }
};

/**
 * Answers a natural-language question about a JPEG screenshot in one concise spoken sentence.
 */
export const describeScreenStatus = async (base64, question, { includeTts = false, skipTts = false, replyLangOverride = null, visionMode = "screen" } = {}) => {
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
        ...(replyLangOverride === "en" ? ["LANGUAGE OVERRIDE: Answer in clear, natural ENGLISH only (no Roman Hinglish)."] : []),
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
        const shouldSynthTts = Boolean(includeTts) && !Boolean(skipTts);
        if (shouldSynthTts && answer) {
            try {
                const ttsRes = await synthesizeSpeechWithMeta(answer, "en", { action: "SCREEN_QUERY" });
                audioBase64 = ttsRes?.audioBase64 || null;
                lipSync = ttsRes?.lipSync || null;
                ttsMs = timer.mark().dt;
            } catch {
                ttsMs = timer.mark().dt;
            }
        }
        console.log(`[vision:ask] mode=${visionMode} model=${modelName} img_bytes=${imgBytes} llm_ms=${ms} parse_ms=${parseMs} tts_ms=${ttsMs}${skipTts ? " tts_skipped=true" : ""} words=${lipSync?.wordBoundaries?.length || 0} total=${timer.elapsed()}ms`);
        return {
            ok: true,
            answer,
            text: answer,
            audioBase64: audioBase64 || null,
            mimeType: audioBase64 ? "audio/mpeg" : null,
            lipSync,
            ttsMs,
            ttsSkipped: Boolean(skipTts),
        };
    } catch (err) {
        return { ok: false, reason: err?.message || "vision_error" };
    }
};

/**
 * Pure parser for POST /api/media/find (exported for unit tests).
 */
export const parseMediaFindJson = (rawText, itemCount = 0) => {
    const cleaned = String(rawText || "")
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, matchIndex: -1, reason: "invalid_json" };
    let parsed = null;
    try { parsed = JSON.parse(match[0]); } catch { return { ok: false, matchIndex: -1, reason: "invalid_json" }; }
    const idx = Number(parsed?.matchIndex);
    if (!parsed || parsed.ok !== true || !Number.isInteger(idx) || idx < 0 || idx >= itemCount) {
        return { ok: false, matchIndex: -1, reason: String(parsed?.reason || "no_match").slice(0, 100) };
    }
    return {
        ok: true,
        matchIndex: idx,
        label: String(parsed.label || "").slice(0, 80),
        reason: String(parsed.reason || "matched").slice(0, 120),
    };
};

/**
 * Finds the best matching media item across a capped batch (<= 12) of compact JPEG thumbnails.
 * Uses VISION_MODEL_PRIMARY (gemini-3.1-flash-lite) with hedged fallback.
 */
export const findMediaByThumbnails = async ({ query = "", thumbnails = [] } = {}) => {
    const cleanQuery = String(query || "").trim();
    const items = (Array.isArray(thumbnails) ? thumbnails : [])
        .slice(0, 12)
        .map((t, i) => ({
            index: Number.isInteger(Number(t?.index)) ? Number(t.index) : i,
            name: String(t?.name || `item_${i}`).slice(0, 60),
            base64: stripDataUrlPrefix(t?.base64 || ""),
        }))
        .filter((t) => Boolean(t.base64));

    if (!cleanQuery || items.length === 0) {
        return { ok: false, matchIndex: -1, reason: "missing_query_or_thumbnails" };
    }

    const genAI = getClient();
    const models = [...new Set(VISION_MODELS.map((m) => String(m || "").trim()).filter(Boolean))];
    const parts = [
        {
            text: [
                `Find the SINGLE image that best matches the user's description: "${cleanQuery}".`,
                `There are ${items.length} thumbnails labeled index 0 to ${items.length - 1} in order.`,
                'Return STRICT raw JSON only: {"ok":true|false,"matchIndex":<0..N-1 or -1>,"label":"<short label>","reason":"<brief reason>"}',
            ].join("\n"),
        },
    ];
    let totalBytes = 0;
    for (let i = 0; i < items.length; i += 1) {
        totalBytes += Math.round((items[i].base64.length * 3) / 4);
        parts.push({ text: `Thumbnail index=${i} (${items[i].name}):` });
        parts.push({ inlineData: { mimeType: "image/jpeg", data: items[i].base64 } });
    }

    const timer = createStepTimer("media:find");
    try {
        const { output, modelName, geminiMs } = await runWithHedgedChain({
            models,
            label: "media-find",
            timeoutsMs: [MODEL_TIMEOUT_MS, MODEL_TIMEOUT_MS],
            hedgeDelayMs: 2400,
            bytes: totalBytes,
            isFallbackError: () => true,
            withTimeout,
            fallbackChain: async () => { throw new Error("Media find chain exhausted"); },
            runner: async (mName, reqSignal) => {
                const model = genAI.getGenerativeModel({
                    model: mName,
                    generationConfig: { maxOutputTokens: 120, temperature: 0.1 },
                });
                const result = await model.generateContent(parts, reqSignal ? { signal: reqSignal } : undefined);
                const text = String(result?.response?.text?.() || "").trim();
                if (!text) throw new Error("Empty media-find response.");
                return text;
            },
        });
        const parsed = parseMediaFindJson(output, items.length);
        console.log(`[media:find] model=${modelName} count=${items.length} bytes=${totalBytes} llm_ms=${geminiMs} ok=${parsed.ok} total=${timer.elapsed()}ms`);
        return parsed;
    } catch (err) {
        return { ok: false, matchIndex: -1, reason: err?.message || "media_find_error" };
    }
};
