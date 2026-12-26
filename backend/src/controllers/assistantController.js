import jwt from "jsonwebtoken";
import MemoryChunk, { MEMORY_SPEAKERS } from "../models/MemoryChunk.js";
import User from "../models/User.js";
import { getJwtSecret } from "../middleware/authMiddleware.js";
import { buildUserProfileContext } from "../utils/profileContext.js";
import { generateEmbedding } from "../services/embeddingService.js";
import { searchRelevantMemories } from "../services/ragService.js";
import { generateAssistantReply, generateProactiveCheckIn, respondFromAudio } from "../services/geminiService.js";
import { getCachedWakeGreetingInstant, synthesizeSpeechBase64 } from "../services/ttsService.js";
import { getDewasWeatherSummary } from "../services/weatherService.js";

const WAKE_REGEX = /\b(hi\s+flow|hey\s+flow|hello\s+flow|hi\s+flo|high\s+flow|hey\s+flo|flow)\b/i;
const ONLY_NOISE_REGEX = /^[\d\s.,!?;:'"()\-_[\]{}\\/|]+$/;
const DEDUPE_WINDOW_MS = 8000;
const recentTurns = new Map();

const isDuplicateTurn = (userId, transcript) => {
    const key = `${userId}:${String(transcript || "").trim().toLowerCase()}`;
    if (!transcript) return false;
    const now = Date.now();
    const last = recentTurns.get(key) || 0;
    if (now - last < DEDUPE_WINDOW_MS) return true;
    recentTurns.set(key, now);
    if (recentTurns.size > 100) {
        for (const [k, ts] of recentTurns) {
            if (now - ts > DEDUPE_WINDOW_MS) recentTurns.delete(k);
        }
    }
    return false;
};

const isNoiseTranscript = (text) => {
    const cleaned = String(text || "").trim();
    return cleaned.length < 3 || ONLY_NOISE_REGEX.test(cleaned);
};

const detectWakePhrase = (transcript) => {
    if (!WAKE_REGEX.test(transcript)) return { matched: false, bareWake: false, cleanedText: transcript };
    const stripped = transcript.replace(WAKE_REGEX, "").replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, "").trim();
    return { matched: true, bareWake: stripped.length < 3 || ONLY_NOISE_REGEX.test(stripped), cleanedText: stripped || transcript.trim() };
};

const resolveProfileContext = async (req) => {
    try {
        const header = req.headers?.authorization || "";
        if (!header.startsWith("Bearer ")) return "";
        const token = header.slice(7).trim();
        if (!token) return "";
        const decoded = jwt.verify(token, getJwtSecret());
        const userId = String(decoded.sub || decoded.id || "");
        if (!userId) return "";
        const user = await User.findById(userId).select("name dob gender city address occupation bio").lean();
        return buildUserProfileContext(user);
    } catch {
        return "";
    }
};

const saveMemoryAsync = (userId, text, type = "note", speaker = "owner") => {
    const cleaned = String(text || "").trim();
    if (!cleaned) return;
    const rawType = String(type).toLowerCase();
    const mappedType = rawType === "reminder" ? "plan" : ["plan", "note", "habit", "preference"].includes(rawType) ? rawType : "note";
    const safeSpeaker = MEMORY_SPEAKERS.includes(speaker) ? speaker : "system";
    generateEmbedding(cleaned)
        .then((embedding) => MemoryChunk.create({ userId, text: cleaned, embedding, speaker: safeSpeaker, type: mappedType }))
        .then(() => console.log(`[rag:saved] (${mappedType}/${safeSpeaker}): "${cleaned}"`))
        .catch((err) => console.warn(`[rag:save_failed] ${err.message}`));
};

const saveActionMemoryAsync = (userId, action) => {
    if (action?.type !== "SAVE_MEMORY") return;
    saveMemoryAsync(userId, action.payload?.text, action.payload?.type || "note", "owner");
};

const runRagPipeline = async ({ userId, text, speaker, calendarContext = "", profileContext = "" }) => {
    const queryEmbedding = await generateEmbedding(text);
    const { memories, searchMode } = await searchRelevantMemories({ userId, queryEmbedding, limit: 5 });
    const { reply, action, silent, model } = await generateAssistantReply({ text, speaker, calendarContext, memories, profileContext });
    if (!silent) saveActionMemoryAsync(userId, action);
    const audioBase64 = !silent ? await synthesizeSpeechBase64(reply) : null;
    return { reply, action: silent ? null : action, silent, model, searchMode, retrievedMemories: memories.length, audioBase64, audioMimeType: audioBase64 ? "audio/mpeg" : null };
};

/**
 * POST /api/assistant — Text-based RAG assistant with optional tool calling.
 */
export const askAssistant = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { text, calendarContext = "", speaker = "owner" } = req.body || {};
        const cleanedText = String(text || "").trim();
        if (!cleanedText) return res.status(400).json({ success: false, error: "Field 'text' is required and cannot be empty." });

        const safeSpeaker = MEMORY_SPEAKERS.includes(speaker) ? speaker : "owner";
        const profileContext = await resolveProfileContext(req);
        const result = await runRagPipeline({ userId, text: cleanedText, speaker: safeSpeaker, calendarContext, profileContext });

        console.log(`[assistant] speaker=${safeSpeaker} | action=${result.action?.type || "none"} | tts=${Boolean(result.audioBase64)} | reply=${result.silent ? "SILENT" : `"${result.reply}"`}`);
        return res.status(200).json({
            success: true, silent: result.silent, wokeUp: false, reply: result.reply, action: result.action, searchMode: result.searchMode,
            ...(result.audioBase64 ? { audioBase64: result.audioBase64, audioMimeType: result.audioMimeType } : {}),
            meta: { model: result.model, searchMode: result.searchMode, retrievedMemories: result.retrievedMemories },
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/assistant/audio — Dynamic Situation-Aware Listening + Passive RAG Memory.
 */
export const askAssistantAudio = async (req, res, next) => {
    const reqStart = Date.now();
    try {
        const userId = req.user.id;
        if (!req.file?.buffer) return res.status(400).json({ success: false, error: "Audio file field 'audio' is required." });

        const uploadBytes = req.file.buffer.length;
        const isAwake = req.body?.isAwake === undefined ? true : String(req.body.isAwake).toLowerCase() !== "false";
        const rawSpeaker = String(req.body?.speaker || "owner");
        const requestedSpeaker = MEMORY_SPEAKERS.includes(rawSpeaker) ? rawSpeaker : "owner";
        const mimeType = req.file.mimetype || "audio/m4a";

        const [profileContext, profileFacts, recentChat] = await Promise.all([
            resolveProfileContext(req),
            MemoryChunk.find({ userId, category: "profile" }).limit(18).select("text speaker type").lean(),
            MemoryChunk.find({ userId, category: { $ne: "profile" } }).sort({ createdAt: -1 }).limit(5).select("text speaker type").lean(),
        ]);
        const recentMemories = [...profileFacts, ...recentChat];

        const shot = await respondFromAudio(req.file.buffer, mimeType, recentMemories, requestedSpeaker, profileContext, isAwake);
        const geminiMs = shot.geminiMs || 0;

        // 1. Noise
        if (shot.intent === "noise" || isNoiseTranscript(shot.transcript)) {
            console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} total_ms=${Date.now() - reqStart} mode=noise_filtered transcript="${shot.transcript}"`);
            return res.status(200).json({ success: true, silent: true, wokeUp: false, intent: "noise", action: null, transcript: shot.transcript, reply: "", audioBase64: null, searchMode: "noise_filtered" });
        }

        // 1b. Deduplicate rapid echo / identical transcript within 8s
        if (isDuplicateTurn(userId, shot.transcript)) {
            console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} total_ms=${Date.now() - reqStart} mode=duplicate_skipped transcript="${shot.transcript}"`);
            return res.status(200).json({ success: true, silent: true, wokeUp: false, action: null, transcript: shot.transcript, reply: "", audioBase64: null, searchMode: "duplicate_skipped" });
        }

        const wakeCheck = detectWakePhrase(shot.transcript);
        const nonOwnerWithoutWake = requestedSpeaker !== "owner" && !wakeCheck.matched;

        // 2. Side conversation (or non-owner without explicit wake phrase)
        if (shot.intent === "side_conversation" || nonOwnerWithoutWake) {
            if (shot.important_memory) {
                saveMemoryAsync(userId, shot.important_memory, "note", requestedSpeaker === "owner" ? "owner" : "friend");
                console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} total_ms=${Date.now() - reqStart} mode=passive_rag_saved transcript="${shot.transcript}" memory="${shot.important_memory}"`);
                return res.status(200).json({ success: true, silent: true, wokeUp: false, intent: "side_conversation", important_memory: shot.important_memory, action: null, transcript: shot.transcript, reply: "", audioBase64: null, searchMode: "passive_rag_saved" });
            }
            console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} total_ms=${Date.now() - reqStart} mode=side_chat_skipped transcript="${shot.transcript}"`);
            return res.status(200).json({ success: true, silent: true, wokeUp: false, intent: "side_conversation", action: null, transcript: shot.transcript, reply: "", audioBase64: null, searchMode: "side_chat_skipped" });
        }

        // 3. Instant pre-warmed bare wake greeting ("Hi Flow" / "Hey Flow")
        if (!isAwake && wakeCheck.matched && wakeCheck.bareWake) {
            const wakeStart = Date.now();
            const greeting = getCachedWakeGreetingInstant();
            const wakeTtsMs = Date.now() - wakeStart;
            console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} wake_tts_ms=${wakeTtsMs} total_ms=${Date.now() - reqStart} mode=bare_wake cached=${Boolean(greeting.audioBase64)} transcript="${shot.transcript}"`);
            return res.status(200).json({
                success: true, silent: false, wokeUp: true, intent: "addressed_to_ai", action: null,
                transcript: shot.transcript, reply: greeting.text, searchMode: "cached_wake_greeting",
                ...(greeting.audioBase64 ? { audioBase64: greeting.audioBase64, audioMimeType: greeting.audioMimeType } : {}),
            });
        }

        // 4. Addressed to AI — respond normally with TTS + actions (even if isAwake=false)
        if (!shot.reply) {
            console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} total_ms=${Date.now() - reqStart} mode=single_shot_silent transcript="${shot.transcript}"`);
            return res.status(200).json({ success: true, silent: true, wokeUp: !isAwake, intent: shot.intent, action: null, transcript: shot.transcript, reply: "", audioBase64: null, searchMode: "single_shot_silent" });
        }

        saveActionMemoryAsync(userId, shot.action);
        // Skip redundant passive RAG save when an explicit device action is already executing
        if (shot.important_memory && !shot.action?.type) {
            saveMemoryAsync(userId, shot.important_memory, "note", "owner");
        }

        const ttsStart = Date.now();
        const audioBase64 = await synthesizeSpeechBase64(shot.reply);
        const ttsMs = Date.now() - ttsStart;
        const totalMs = Date.now() - reqStart;

        console.log(`[perf] upload_bytes=${uploadBytes} gemini_ms=${geminiMs} tts_ms=${ttsMs} total_ms=${totalMs} mode=addressed_to_ai action=${shot.action?.type || "none"}`);
        console.log(`[assistant-audio] isAwake=${isAwake} | transcript="${shot.transcript}" | reply="${shot.reply}"`);

        return res.status(200).json({
            success: true, silent: false, wokeUp: !isAwake, intent: "addressed_to_ai",
            important_memory: shot.important_memory, transcript: shot.transcript, reply: shot.reply, action: shot.action,
            searchMode: "situation_aware_direct",
            ...(audioBase64 ? { audioBase64, audioMimeType: "audio/mpeg" } : {}),
            meta: { model: shot.model, searchMode: "situation_aware_direct", retrievedMemories: recentMemories.length, uploadBytes, geminiMs, ttsMs, totalMs },
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/assistant/proactive — Natural time-of-day check-in with cached Dewas weather.
 */
export const handleProactiveCheckIn = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const recentReplies = Array.isArray(req.body?.recentReplies)
            ? req.body.recentReplies.map((r) => String(r || "").trim()).filter(Boolean).slice(0, 5)
            : [];
        const calendarContext = typeof req.body?.calendarContext === "string"
            ? req.body.calendarContext.trim().slice(0, 1000)
            : "";

        const [weatherSummary, recentMemories] = await Promise.all([
            getDewasWeatherSummary(),
            MemoryChunk.find({ userId }).sort({ createdAt: -1 }).limit(5).select("text speaker type").lean(),
        ]);

        const result = await generateProactiveCheckIn({
            memories: recentMemories,
            weatherSummary: weatherSummary || "",
            recentReplies,
            calendarContext,
        });
        const audioBase64 = !result.silent ? await synthesizeSpeechBase64(result.reply) : null;
        console.log(`[assistant-proactive] weather="${weatherSummary || "n/a"}" | tts=${Boolean(audioBase64)} | reply=${result.silent ? "SILENT" : `"${result.reply}"`}`);

        return res.status(200).json({
            success: true, silent: result.silent, reply: result.reply, action: null, weather: weatherSummary,
            ...(audioBase64 ? { audioBase64, audioMimeType: "audio/mpeg" } : {}),
            meta: { model: result.model, retrievedMemories: recentMemories.length },
        });
    } catch (error) {
        return next(error);
    }
};
