import { GoogleGenerativeAI } from "@google/generative-ai";

const DEFAULT_PRIMARY_MODEL = "gemini-3.1-flash-lite";
const DEFAULT_MAX_OUTPUT_TOKENS = 120;
const MODEL_TIMEOUT_MS = 8000;
const VALID_INTENTS = ["addressed_to_ai", "side_conversation", "noise"];
const VALID_EMOTIONS = ["neutral", "happy", "curious", "empathetic", "playful", "focused"];
const VALID_AVATAR_ACTIONS = ["none", "raise_hand", "jump", "laugh", "wave", "nod", "shrug", "bow"];

const normalizeEmotion = (raw) => {
    const cleaned = String(raw || "").trim().toLowerCase();
    return VALID_EMOTIONS.includes(cleaned) ? cleaned : "neutral";
};

const normalizeAvatarAction = (raw) => {
    const cleaned = String(raw || "").trim().toLowerCase();
    return VALID_AVATAR_ACTIONS.includes(cleaned) ? cleaned : "none";
};

const getIstNow = () => `${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`;

const SYSTEM_INSTRUCTION = [
    "You are FlowOS, a proactive, screenless voice-first AI companion speaking through Bluetooth earbuds.",
    "Language & voice rules (STRICT):",
    "- Match the user's CURRENT turn language strictly: English→crisp natural English; Hindi/Hinglish→clear Devanagari Hindi.",
    "- Plain spoken text only: never use markdown, bullets, asterisks, or emojis.",
    "- Strict brevity: maximum 18–22 words (1 short, crisp, natural sentence).",
    "Behavioral rules:",
    "1. Do NOT repeat saved reminders/plans on casual greetings or unrelated questions. ONLY cite a memory when asked about plans/schedule/personal info OR on a real time conflict.",
    '2. Proactive check-ins: NEVER give random trivia/geography facts. Never repeat time, temperature, or recent topics.',
].join("\n");

const ACTION_SCHEMA_HINT = [
    'Supported optional "action" (DEFAULT MUST be null for normal chat, unclear audio, or general knowledge):',
    '- SAVE_MEMORY: {"type":"SAVE_MEMORY","payload":{"text":"...","type":"reminder"|"note"|"plan"}}',
    '- SET_ALARM: {"type":"SET_ALARM","payload":{"hour":<0-23>,"minutes":<0-59>,"message":"..."}} (STRICT: emit ONLY when the CURRENT utterance explicitly says "alarm"/"अलार्म"/"wake me" WITH a specific time; NEVER guess a time or repeat from saved memories)',
    '- PLAY_YOUTUBE: {"type":"PLAY_YOUTUBE","payload":{"query":"..."}}',
    '- INSTAGRAM_REELS: {"type":"INSTAGRAM_REELS","payload":{"scrollCount":1}}',
    '- PLAYSTORE_INSTALL: {"type":"PLAYSTORE_INSTALL","payload":{"appName":"..."}}',
    '- SEND_WHATSAPP: {"type":"SEND_WHATSAPP","payload":{"contactName":"<clean contact name>","message":"<message text>"}} (send a WhatsApp message to a named contact from any Hindi/English/Hinglish phrasing)',
    '- CALL_WHATSAPP: {"type":"CALL_WHATSAPP","payload":{"contactName":"<clean contact name>","callType":"audio"|"video"}} (place a WhatsApp voice/audio or video call to a named contact from any Hindi/English/Hinglish phrasing)',
    '- WHATSAPP_SEND: {"type":"WHATSAPP_SEND","payload":{"phone":"","text":"..."}}',
    '- CALL_PHONE: {"type":"CALL_PHONE","payload":{"number":"...","autoCall":false}}',
    '- SYSTEM_ACTION: {"type":"SYSTEM_ACTION","payload":{"action":"BACK"|"HOME"|"RECENTS"|"NOTIFICATIONS"|"QUICK_SETTINGS"|"SCREENSHOT"|"WIFI"|"BLUETOOTH"|"HOTSPOT"|"INTERNET"}}',
    '- MEDIA_CONTROL: {"type":"MEDIA_CONTROL","payload":{"command":"PLAY"|"PAUSE"|"NEXT"|"PREVIOUS"}}',
    '- RETURN_TO_FLOW: {"type":"RETURN_TO_FLOW","payload":{}} (for any Hindi/English/Hinglish request meaning close the current app and return to you / open FlowOS / wapas aa ja / apna app khol)',
    '- OPEN_APP: {"type":"OPEN_APP","payload":{"appName":"<clean app name e.g. YouTube, Instagram, WhatsApp, Settings>"}} (normalize multilingual app names into the clean English app label)',
    '- SCROLL / TAP_TEXT: {"type":"SCROLL","payload":{"direction":"up"|"down"}} | {"type":"TAP_TEXT","payload":{"text":"..."}}',
].join("\n");

const TRANSCRIBE_INSTRUCTION = [
    "Transcribe spoken words accurately (English, Hindi, or Hinglish).",
    'Hint: assistant is named "Flow" and users often say "Hi Flow" or "Hey Flow".',
    "Output ONLY the clean transcript text, or empty string for silence/noise.",
].join(" ");

const buildModelChain = (audioOnly = false) => {
    const raw = audioOnly
        ? [
            process.env.GEMINI_AUDIO_MODEL || "gemini-3.1-flash-lite",
            process.env.GEMINI_AUDIO_FALLBACK_MODEL || "gemini-3.5-flash-lite",
            ...(process.env.GEMINI_AUDIO_THIRD_MODEL ? [process.env.GEMINI_AUDIO_THIRD_MODEL] : []),
          ]
        : [process.env.GEMINI_MODEL || DEFAULT_PRIMARY_MODEL, "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemma-4-31b-it"];
    return [...new Set(raw.map((m) => String(m || "").trim()).filter(Boolean))];
};

const withTimeout = (promise, ms, label, signal = null) => {
    if (signal?.aborted) {
        const err = new Error(`${label} aborted`);
        err.name = "AbortError";
        return Promise.reject(err);
    }
    let timer = null;
    let onAbort = null;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        if (signal) {
            onAbort = () => {
                const err = new Error(`${label} aborted`);
                err.name = "AbortError";
                reject(err);
            };
            signal.addEventListener("abort", onAbort, { once: true });
        }
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
        if (signal && onAbort) signal.removeEventListener("abort", onAbort);
    });
};

const getClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        const err = new Error("GEMINI_API_KEY is not configured on the server.");
        err.statusCode = 500;
        throw err;
    }
    return new GoogleGenerativeAI(apiKey);
};

const formatMemories = (memories = []) =>
    memories.length > 0
        ? memories.map((m, i) => `${i + 1}. [${m.type || "note"}/${m.speaker || "owner"}] ${m.text}`).join("\n")
        : "(None.)";

const normalizeAction = (action) => {
    if (!action || typeof action !== "object") return null;
    const rawType = typeof action.type === "string" ? action.type : typeof action.action === "string" ? action.action : "";
    const type = rawType.trim().toUpperCase();
    const allowed = ["SAVE_MEMORY", "RETURN_TO_FLOW", "OPEN_APP", "SET_ALARM", "OPEN_SETTINGS", "PLAY_YOUTUBE", "INSTAGRAM_REELS", "PLAYSTORE_INSTALL", "PLAY_STORE", "SEND_WHATSAPP", "CALL_WHATSAPP", "WHATSAPP_SEND", "WHATSAPP_MSG", "CALL_PHONE", "SYSTEM_ACTION", "MEDIA_CONTROL", "SCROLL", "TAP_TEXT"];
    if (!allowed.includes(type)) return null;
    const payload = action.payload && typeof action.payload === "object" ? action.payload : action.params && typeof action.params === "object" ? action.params : {};
    return { type, payload };
};

const normalizeIntent = (rawIntent, transcript, reply) => {
    const cleaned = String(rawIntent || "").trim().toLowerCase();
    if (VALID_INTENTS.includes(cleaned)) return cleaned;
    if (!transcript) return "noise";
    if (!reply || reply.toUpperCase() === "SILENT") return "side_conversation";
    return "addressed_to_ai";
};

const parseJsonReply = (raw) => {
    const cleaned = String(raw || "").replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const tryParse = (str) => {
        const parsed = JSON.parse(str);
        const transcript = String(parsed?.transcript || "").trim();
        const reply = String(parsed?.reply || "").trim();
        const rawMemory = parsed?.important_memory;
        const important_memory = typeof rawMemory === "string" && rawMemory.trim() && rawMemory.trim().toLowerCase() !== "null"
            ? rawMemory.trim()
            : null;
        return {
            transcript,
            intent: normalizeIntent(parsed?.intent, transcript, reply),
            important_memory,
            reply,
            emotion: normalizeEmotion(parsed?.emotion),
            avatarAction: normalizeAvatarAction(parsed?.avatarAction),
            action: normalizeAction(parsed?.action),
        };
    };
    try {
        return tryParse(cleaned);
    } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) {
            try { return tryParse(match[0]); } catch { /* ignore */ }
        }
        return { transcript: "", intent: "noise", important_memory: null, reply: "", emotion: "neutral", avatarAction: "none", action: null };
    }
};

const isFallbackError = (error) => {
    if (error?.name === "AbortError") return false;
    const status = error?.status || error?.statusCode;
    if (status === 503 || status === 429 || status === 404) return true;
    return /503|429|404|overloaded|unavailable|not found|rate limit|resource_exhausted|timed out/i.test(String(error?.message || ""));
};

const runWithChain = async ({ models, runner, label, timeoutsMs = null, signal = null }) => {
    let lastError = null;
    for (let i = 0; i < models.length; i += 1) {
        if (signal?.aborted) {
            const abortErr = new Error(`${label} aborted`);
            abortErr.name = "AbortError";
            throw abortErr;
        }
        const modelName = models[i];
        const timeoutMs = Array.isArray(timeoutsMs) ? timeoutsMs[i] || timeoutsMs[timeoutsMs.length - 1] : MODEL_TIMEOUT_MS;
        const startedAt = Date.now();
        try {
            const output = await withTimeout(runner(modelName), timeoutMs, `${label} (${modelName})`, signal);
            const geminiMs = Date.now() - startedAt;
            console.log(`[geminiService] ${label} model: ${modelName} (${geminiMs}ms)`);
            return { output, modelName, geminiMs };
        } catch (error) {
            lastError = error;
            if (error?.name === "AbortError" || signal?.aborted) throw error;
            console.warn(`[geminiService] ${label} failed (${modelName}, ${Date.now() - startedAt}ms): ${error.message}`);
            if (!isFallbackError(error)) break;
        }
    }
    const wrapped = new Error(`${label} failed: ${lastError?.message || "All models failed"}`);
    wrapped.statusCode = 502;
    throw wrapped;
};

/**
 * Single-shot situation-aware audio classification + reply + passive memory extraction.
 */
export const respondFromAudio = async (
    buffer,
    mimeType = "audio/m4a",
    memories = [],
    speaker = "owner",
    profileContext = "",
    isAwake = true,
    signal = null
) => {
    if (!buffer || buffer.length === 0) {
        return { transcript: "", intent: "noise", important_memory: null, reply: "", action: null, silent: true, model: null, geminiMs: 0 };
    }

    const genAI = getClient();
    const base64Audio = buffer.toString("base64");
    const prompt = [
        `Current time: ${getIstNow()}`,
        ...(profileContext ? [profileContext] : []),
        `Speaker: ${speaker} | isAwake: ${isAwake}`,
        'Listen to this audio clip. Assistant name: "Flow". Return STRICT raw JSON only (no markdown):',
        '{"transcript":"...","intent":"addressed_to_ai"|"side_conversation"|"noise","emotion":"neutral"|"happy"|"curious"|"empathetic"|"playful"|"focused","avatarAction":"none"|"raise_hand"|"jump"|"laugh"|"wave"|"nod"|"shrug"|"bow","important_memory":null|"...","reply":"...","action":null|{...}}',
        'avatarAction: set when user asks Megumi to do an emote (e.g. "raise your hand", "jump", "laugh", "wave", "bow", "shrug") or when it naturally fits the reply tone; else "none".',
        'Intent rules:',
        '- "addressed_to_ai": calls Flow/FlowOS, asks a direct AI/info question (e.g. "who is PM of India", "what time is it", "play song"), or responds directly while isAwake=true.',
        '- "side_conversation": talking to a friend/another person nearby, calling someone else, background dialogue, TV/reels. Set reply="", action=null.',
        '- "noise": silence, cough, music, typing, short unclear blip, or unintelligible sound. Set transcript="", reply="", important_memory=null, action=null.',
        'If the audio is noisy, silent, cut off, or unclear, return transcript: "", intent: "noise", action: null. NEVER invent or guess an assistant command (like setting an alarm or playing music) that you did not clearly hear.',
        'important_memory: concise 1-sentence fact ONLY if speech contains plans, deadlines, tasks, preferences, decisions, or names/dates worth remembering; else null.',
        'reply: populate ONLY when intent="addressed_to_ai". Max 18–22 words, Devanagari Hindi for Hindi/Hinglish or crisp English for English.',
        ACTION_SCHEMA_HINT,
        `Saved Memories (${memories.length}, cite ONLY if relevant or conflict):`,
        formatMemories(memories),
    ].join("\n");

    const { output, modelName, geminiMs } = await runWithChain({
        models: buildModelChain(true),
        label: "audio-shot",
        timeoutsMs: [5000, 5500],
        signal,
        runner: async (modelName) => {
            const model = genAI.getGenerativeModel({
                model: modelName,
                systemInstruction: SYSTEM_INSTRUCTION,
                generationConfig: { maxOutputTokens: 160, temperature: 0.25 },
            });
            const result = await model.generateContent(
                [{ text: prompt }, { inlineData: { mimeType: mimeType || "audio/m4a", data: base64Audio } }],
                signal ? { signal } : undefined
            );
            return result?.response?.text?.()?.trim() || "";
        },
    });

    const parsed = parseJsonReply(output);
    const silent = parsed.intent !== "addressed_to_ai" || !parsed.reply || parsed.reply.toUpperCase() === "SILENT";
    const hasExplicitAlarm = /\b(alarm|wake\s*me|utha\s*de|utha\s*dena|jaga\s*de)\b|अलार्म|उठा\s*दे|जगा\s*दे/i.test(parsed.transcript);
    let finalAction = silent ? null : parsed.action;
    if (finalAction?.type === "SET_ALARM" && !hasExplicitAlarm) {
        console.warn(`[geminiService] Stripped unprompted SET_ALARM for transcript="${parsed.transcript}"`);
        finalAction = null;
    }
    return {
        transcript: parsed.transcript,
        intent: parsed.intent,
        important_memory: parsed.important_memory,
        reply: silent ? "" : parsed.reply,
        emotion: silent ? "neutral" : parsed.emotion,
        avatarAction: silent ? "none" : parsed.avatarAction,
        action: finalAction,
        silent,
        model: modelName,
        geminiMs,
    };
};

/**
 * Transcribes an audio chunk using Gemini native inlineData (legacy helper).
 */
export const transcribeAudioChunk = async (buffer, mimeType = "audio/m4a") => {
    if (!buffer || buffer.length === 0) return "";
    const genAI = getClient();
    const base64Audio = buffer.toString("base64");
    const { output } = await runWithChain({
        models: buildModelChain(true),
        label: "transcribe",
        runner: async (modelName) => {
            const model = genAI.getGenerativeModel({ model: modelName, generationConfig: { maxOutputTokens: 100, temperature: 0 } });
            const result = await model.generateContent([{ text: TRANSCRIBE_INSTRUCTION }, { inlineData: { mimeType: mimeType || "audio/m4a", data: base64Audio } }]);
            return result?.response?.text?.()?.trim() || "";
        },
    });
    const cleaned = output.replace(/^["']|["']$/g, "").trim();
    return !cleaned || /^(\[?silence\]?|no speech|none)$/i.test(cleaned) ? "" : cleaned;
};

/**
 * Generates a crisp reply + optional action JSON (or "SILENT" in ambient mode).
 */
export const generateAssistantReply = async ({ text, speaker = "owner", calendarContext = "", memories = [], profileContext = "" }) => {
    const genAI = getClient();
    const maxOutputTokens = Number(process.env.MAX_OUTPUT_TOKENS) || DEFAULT_MAX_OUTPUT_TOKENS;
    const prompt = [
        `Current time: ${getIstNow()}`,
        ...(profileContext ? [profileContext] : []),
        `Speaker: ${speaker}`,
        `Utterance: "${text}"`,
        `Calendar: ${calendarContext ? String(calendarContext).trim() : "None."}`,
        'Return STRICT raw JSON only: {"reply":"...","emotion":"neutral"|"happy"|"curious"|"empathetic"|"playful"|"focused","avatarAction":"none"|"raise_hand"|"jump"|"laugh"|"wave"|"nod"|"shrug"|"bow","action":null|{...}} (max 18–22 words spoken reply).',
        ACTION_SCHEMA_HINT,
        `Saved Memories (${memories.length}, cite ONLY if directly relevant):`,
        formatMemories(memories),
    ].join("\n");

    const { output: rawText, modelName } = await runWithChain({
        models: buildModelChain(false),
        label: "Used",
        runner: async (model) => {
            const isGemma = model.toLowerCase().startsWith("gemma-");
            const cfg = { model, generationConfig: { maxOutputTokens, temperature: 0.3 } };
            if (!isGemma) cfg.systemInstruction = SYSTEM_INSTRUCTION;
            const instance = genAI.getGenerativeModel(cfg);
            const result = await instance.generateContent(isGemma ? `${SYSTEM_INSTRUCTION}\n\n${prompt}` : prompt);
            return result?.response?.text?.()?.trim() || "";
        },
    });

    const parsed = parseJsonReply(rawText);
    const replyText = parsed.reply || rawText;
    const wantsSilent = !replyText || replyText.toUpperCase() === "SILENT";
    if (speaker === "owner" && wantsSilent) return { reply: "Sure, how can I help?", emotion: "neutral", avatarAction: "none", action: null, silent: false, model: modelName };
    return { reply: wantsSilent ? "SILENT" : replyText, emotion: wantsSilent ? "neutral" : parsed.emotion, avatarAction: wantsSilent ? "none" : parsed.avatarAction, action: wantsSilent ? null : parsed.action, silent: wantsSilent, model: modelName };
};

/**
 * Generates a natural proactive daily-life check-in (or "SILENT") with anti-repetition rules.
 */
export const generateProactiveCheckIn = async ({ memories = [], weatherSummary = "", recentReplies = [] }) => {
    const genAI = getClient();
    const recentBlock = recentReplies.length > 0 ? recentReplies.slice(0, 5).map((r, i) => `${i + 1}. "${r}"`).join("\n") : "(None.)";
    const prompt = [
        `Current time: ${getIstNow()}`,
        `Current weather (mention ONLY if notable): ${weatherSummary || "Unavailable."}`,
        "- NEVER give random trivia/geography facts. NEVER repeat time, temperature, or Recent Replies.",
        '- Return exact word "SILENT" unless genuine time-sensitive reminder, notable weather, or warm time-of-day check-in (max 15–18 words).',
        `Saved Memories (${memories.length}):`, formatMemories(memories),
        "Recent Replies (DO NOT repeat):", recentBlock,
    ].join("\n");

    const { output: rawText, modelName } = await runWithChain({
        models: buildModelChain(false),
        label: "proactive",
        runner: async (model) => {
            const isGemma = model.toLowerCase().startsWith("gemma-");
            const cfg = { model, generationConfig: { maxOutputTokens: 70, temperature: 0.45 } };
            if (!isGemma) cfg.systemInstruction = SYSTEM_INSTRUCTION;
            const instance = genAI.getGenerativeModel(cfg);
            const result = await instance.generateContent(isGemma ? `${SYSTEM_INSTRUCTION}\n\n${prompt}` : prompt);
            return result?.response?.text?.()?.trim() || "SILENT";
        },
    });

    const wantsSilent = !rawText || rawText.toUpperCase() === "SILENT";
    return { reply: wantsSilent ? "SILENT" : rawText, silent: wantsSilent, model: modelName };
};

export const generateProactiveResponse = generateAssistantReply;
