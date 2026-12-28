import { GoogleGenerativeAI } from "@google/generative-ai";
import { runWithHedgedChain } from "./hedgedRunner.js";
import { buildAudioShotDepthRule, classifyResponseDepth } from "./companion/responsePolicy.js";
import {
    TEXT_MODEL_FALLBACKS,
    TEXT_MODEL_PRIMARY,
    VOICE_MODEL_FALLBACK,
    VOICE_MODEL_PRIMARY,
} from "../config/aiModels.js";

const DEFAULT_PRIMARY_MODEL = TEXT_MODEL_PRIMARY;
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
    "- Match the user's CURRENT turn language using ROMAN/LATIN script only (English→crisp English; Hindi/Hinglish→natural Roman Hinglish like 'Main WhatsApp khol raha hoon'). NEVER output Devanagari script so fast en-IN-NeerjaNeural TTS stays active.",
    "- Transliterate ALL contactName values to clean Roman/English script (e.g., 'प्रीतम चौहान' -> 'Pritam Chauhan'). A fresh corrected contact name in the latest utterance ALWAYS overrides stale pendingAction.contact.",
    "- Plain spoken text only: never use markdown, bullets, asterisks, or emojis.",
    "- Adaptive length: follow the turn's depth instruction (short for actions, full natural length for essays, stories, explanations, or explicit word counts).",
    "Behavioral rules:",
    "1. Do NOT repeat saved reminders/plans on casual greetings or unrelated questions. ONLY cite a memory when asked about plans/schedule/personal info OR on a real time conflict.",
    '2. Proactive check-ins: NEVER give random trivia/geography facts. Never repeat time, temperature, or recent topics.',
].join("\n");

const ACTION_SCHEMA_HINT = [
    'Supported optional "action" (DEFAULT MUST be null for normal chat, unclear audio, or general knowledge):',
    '- SAVE_MEMORY: {"type":"SAVE_MEMORY","payload":{"text":"...","type":"reminder"|"note"|"plan"}}',
    '- SET_ALARM: {"type":"SET_ALARM","payload":{"hour":<0-23>,"minutes":<0-59>,"message":"..."}} (STRICT: emit ONLY when the CURRENT utterance explicitly says "alarm"/"अलार्म"/"wake me" WITH a specific time; NEVER guess a time or repeat from saved memories)',
    '- PLAY_YOUTUBE: {"type":"PLAY_YOUTUBE","payload":{"query":"..."}}',
    '- INSTAGRAM_ACTION: {"type":"INSTAGRAM_ACTION","payload":{"op":"reels"|"reels_open"|"reels_scroll"|"reels_next"|"reels_prev"|"reels_like"|"reels_watch_start"|"reels_watch_stop"|"reels_back"|"story_open"|"story_next"|"story_prev"|"story_like"|"story_reply"|"publish_post"|"publish_reel"|"switch_account","direction":"up"|"down","scrollCount":1,"autoBackOnEnd":false,"handle":"<optional @handle>","replyText":"<optional story reply>","caption":"<optional post/reel caption>","location":"<optional location tag>"}} (preferred for all Instagram actions; INSTAGRAM_REELS kept as alias)',
    '- INSTAGRAM_REELS: {"type":"INSTAGRAM_REELS","payload":{"scrollCount":1}}',
    '- PLAYSTORE_INSTALL: {"type":"PLAYSTORE_INSTALL","payload":{"appName":"..."}} (ONLY when user explicitly says "Play Store" OR asks to install an Android app from Home/unrelated app! If inside Edge Gallery / Chrome / Flipkart Lite and user says "download this" / "search" / "tap", emit VISUAL_TASK — NEVER hijack with PLAYSTORE_INSTALL)',
    '- PLAYSTORE_UPDATE_ALL: {"type":"PLAYSTORE_UPDATE_ALL","payload":{}} (when the user asks to update all apps or check for app updates on Play Store in any language or phrasing)',
    '- PLAYSTORE_CANCEL: {"type":"PLAYSTORE_CANCEL","payload":{"appName":"<optional app name>"}} (when the user asks to cancel an ongoing Play Store download, install, or update — NEVER return action=none)',
    '- SEND_WHATSAPP: {"type":"SEND_WHATSAPP","payload":{"contactName":"<clean contact name or __CURRENT_CHAT__>","message":"<literal message text>","confirmBeforeSend":<true for type/draft only, false for send>}} (extract short literal messages like "hi", "hey", "ok", "haan", "hello" verbatim! For "<text> send this message to <contact>", put "<text>" in message and "<contact>" in contactName. Use confirmBeforeSend:true for "type kar do"/"likh do" and false for "send karo". If user gave NO message text yet, still emit SEND_WHATSAPP with message:"" only if asking for the missing slot — server will hold it as pendingAction)',
    '- CALL_WHATSAPP: {"type":"CALL_WHATSAPP","payload":{"contactName":"<clean contact name>","callType":"audio"|"video"}} (place a WhatsApp voice/audio or video call to a named contact from any Hindi/English/Hinglish phrasing)',
    '- CONFIRM_ACTION: {"type":"CONFIRM_ACTION","payload":{}} (ONLY when the user asks to send a message that is ALREADY typed on screen with NO new message text provided)',
    '- CALL_PHONE: {"type":"CALL_PHONE","payload":{"number":"<optional digits>","contactName":"<optional contact name>","autoCall":false}} (also supports MAKE_CALL / CALL_CONTACT for calling any contact or phone number)',
    '- SYSTEM_ACTION: {"type":"SYSTEM_ACTION","payload":{"action":"VOLUME_UP"|"VOLUME_DOWN"|"VOLUME_MUTE"|"VOLUME_SET"|"BRIGHTNESS_UP"|"BRIGHTNESS_DOWN"|"BRIGHTNESS_SET"|"BACK"|"HOME"|"RECENTS"|"NOTIFICATIONS"|"QUICK_SETTINGS"|"SCREENSHOT"|"WIFI"|"BLUETOOTH"|"HOTSPOT"|"INTERNET","percent":<optional 0-100>,"stream":"<optional music|ring|alarm|notification|call>"}} (NEVER emit QUICK_SETTINGS for brightness requests or MEDIA_CONTROL PREVIOUS for volume requests)',
    '- MEDIA_CONTROL: {"type":"MEDIA_CONTROL","payload":{"command":"PLAY"|"PAUSE"|"RESUME"|"TOGGLE"|"NEXT"|"PREVIOUS"|"STOP"}}',
    '- RETURN_TO_FLOW: {"type":"RETURN_TO_FLOW","payload":{}} (for any Hindi/English/Hinglish request meaning close the current app and return to you / open FlowOS / wapas aa ja / apna app khol)',
    '- OPEN_APP: {"type":"OPEN_APP","payload":{"appName":"<clean app name e.g. YouTube, Instagram, WhatsApp, Settings>","packageName":"<optional Android package name>"}} (normalize multilingual app names into the clean English app label)',
    '- SCREEN_QUERY: {"type":"SCREEN_QUERY","payload":{"question":"<concise question about the visible screen or camera>"}} (when the user asks about what is visible on screen OR in front of the camera — e.g. "mere saamne kya hai?", "ye kya hai?", download percentage, errors, reading text — in any language)',
    '- CAMERA_ACTION: {"type":"CAMERA_ACTION","payload":{"op":"start"|"stop"|"flip"|"switch_to_screen","facing":"back"|"front"}} (when the user asks to open/start front or back camera, flip/switch camera, stop camera, or switch from camera to screen share)',
    '- FILE_ACTION: {"type":"FILE_ACTION","payload":{"op":"list"|"search"|"stat"|"copy"|"move"|"rename"|"read"|"create_file"|"edit"|"append"|"create_folder"|"delete"|"permanent_delete"|"find_duplicates"|"scan_media"|"undo"|"select_index","source":"<path, shortcut, or it>","target":"<dest path or new name>","targetIndex":<optional 1-based result index>,"content":"<optional text>","find":"<optional replace target>","replace":"<optional replacement>","overwrite":<optional boolean>,"permanent":<optional boolean>}} (for EXPLICIT paths/filenames/bulk ops; delete defaults to Trash-first undoable; permanent/bulk always confirm! NEVER emit FILE_ACTION for "ye wali / pehli photo" on an open Gallery screen)',
    '- GET_ORDER_STATUS: {"type":"GET_ORDER_STATUS","payload":{"platform":"<optional amazon|flipkart>","query":"<optional item keyword>"}} (check order/delivery status from notifications first)',
    '- ADD_TO_CART: {"type":"ADD_TO_CART","payload":{"platform":"amazon"|"flipkart","query":"<product name>","variant":"<optional size/color>","maxPrice":<optional rupee cap>}} (search product and add to cart; never auto-buy)',
    '- CHECKOUT_GUARD: {"type":"CHECKOUT_GUARD","payload":{"platform":"amazon"|"flipkart"}} (open cart and pause for manual checkout/payment — never auto-pay)',
    '- VISUAL_TASK: {"type":"VISUAL_TASK","payload":{"goal":"<exact user UI goal>","maxSteps":14}} (UNIVERSAL AUTONOMOUS ACCESS: works across ANY native app, Chrome website, PWA, Gallery, or Play Store! Emit VISUAL_TASK immediately for: "download kar do", "install karo" while looking at a screen, "ispe click karo", "search X and open first result", "select these N photos and share", "update all apps", "drag/long-press/scroll/type". NEVER say "mere paas access nahi hai"!)',
'- CALL_AGENT_OUTBOUND: {"type":"CALL_AGENT_OUTBOUND","payload":{"contactQuery":"<clean contact name>","goal":"<what to say/ask on the phone call>"}} (when user asks FlowOS to call a contact on their behalf and talk/deliver a message, e.g. "Papa ko call karke bol do main 15 min mein aa raha hoon")',
    '- FLASHLIGHT: {"type":"FLASHLIGHT","payload":{"enabled":true|false}} (for torch/flashlight on or off in any language)',
    '- AVATAR_EMOTE: {"type":"AVATAR_EMOTE","payload":{"emote":"wink_left|wink_right|flying_kiss|shy_smile|finger_heart|peace|wave|raise_hand|nod_yes|shake_no|bow|shrug|think_chin|cross_arms|salute|clap|thumbs_up|cheer_pump|dance_groove|facepalm|laugh_bounce|sad_pout|flex_muscle|jump|backflip|frontflip|spin_360","side":"left|right|both"}} (avatar gestures, winks, stunts, dances)',
    '- SCROLL / TAP_TEXT: {"type":"SCROLL","payload":{"direction":"up"|"down"|"left"|"right"|"top"|"bottom"}} | {"type":"TAP_TEXT","payload":{"text":"..."}}',
    'TRUTHFUL NARRATION: When emitting ANY executable action, reply MUST be "" or ultra-short neutral ("Dekh raha hoon."). NEVER claim "Maine khol diya" / "bhej diya" before execution completes! NEVER echo the user command back as reply! Imperative screen commands ("khud click karo", "ad skip kar do", "cross pe click karo", "is button ko dabao") MUST emit VISUAL_TASK or TAP_TEXT, NEVER action=none!',
].join("\n");

const TRANSCRIBE_INSTRUCTION = [
    "Transcribe spoken words accurately (English, Hindi, or Hinglish).",
    'Hint: assistant is named "Flow" and users often say "Hi Flow" or "Hey Flow".',
    "Output ONLY the clean transcript text, or empty string for silence/noise.",
].join(" ");

const buildModelChain = (audioOnly = false) => {
    const raw = audioOnly
        ? [
            VOICE_MODEL_PRIMARY,
            VOICE_MODEL_FALLBACK,
            ...(process.env.GEMINI_AUDIO_THIRD_MODEL ? [process.env.GEMINI_AUDIO_THIRD_MODEL] : []),
          ]
        : [DEFAULT_PRIMARY_MODEL, ...TEXT_MODEL_FALLBACKS];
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
    const allowed = ["SAVE_MEMORY", "RETURN_TO_FLOW", "OPEN_APP", "SCREEN_QUERY", "CAMERA_ACTION", "FILE_ACTION", "VISUAL_TASK", "CALL_AGENT_OUTBOUND", "FLASHLIGHT", "GET_ORDER_STATUS", "ADD_TO_CART", "CHECKOUT_GUARD", "SET_ALARM", "OPEN_SETTINGS", "PLAY_YOUTUBE", "INSTAGRAM_ACTION", "INSTAGRAM_REELS", "PLAYSTORE_INSTALL", "PLAYSTORE_UPDATE_ALL", "PLAYSTORE_CANCEL", "PLAY_STORE", "SEND_WHATSAPP", "CALL_WHATSAPP", "WHATSAPP_SEND", "WHATSAPP_MSG", "CONFIRM_ACTION", "MODIFY_DRAFT", "CANCEL_ACTION", "CALL_PHONE", "MAKE_CALL", "CALL_CONTACT", "SYSTEM_ACTION", "MEDIA_CONTROL", "SCROLL", "TAP_TEXT", "AVATAR_EMOTE"];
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
    signal = null,
    pendingAction = null,
    activeContext = null,
    recentTurns = [],
    replyLangOverride = null,
    companionPrefs = null
) => {
    if (!buffer || buffer.length === 0) {
        return { transcript: "", intent: "noise", important_memory: null, reply: "", action: null, silent: true, model: null, geminiMs: 0 };
    }

    const genAI = getClient();
    const base64Audio = buffer.toString("base64");
    const pendingHint = pendingAction
        ? [
            `PENDING ACTION: ${JSON.stringify(pendingAction)}`,
            'Interpret the user utterance semantically in ANY language (English/Hindi/Hinglish/etc.) relative to this pending action:',
            '- If pendingAction.type is WHATSAPP_DRAFT:',
            '  * Proceed/send/approve (or send what is already typed on screen) -> {"type":"CONFIRM_ACTION","payload":{}} (NEVER emit SEND_WHATSAPP with an empty message)',
            '  * Edit/replace the typed text -> {"type":"MODIFY_DRAFT","payload":{"message":"<new text>"}}',
            '  * Abort/cancel/don\'t send -> {"type":"CANCEL_ACTION","payload":{}}',
            '- If pendingAction.type is WHATSAPP_MESSAGE_SLOT:',
            '  * FlowOS just asked what message to send to pendingAction.contact.',
            '  * Unless the user explicitly cancels or switches to a totally unrelated command, treat their utterance as the EXACT message text and emit {"type":"SEND_WHATSAPP","payload":{"contactName":pendingAction.contact,"message":"<exact user utterance>","confirmBeforeSend":Boolean(pendingAction.confirmBeforeSend)}}.',
            '  * If the user says cancel/stop/nevermind -> {"type":"CANCEL_ACTION","payload":{}}.',
            '- If pendingAction.type is APP_INSTALLED:',
            '  * Open/launch the newly installed app -> {"type":"OPEN_APP","payload":{"appName":pendingAction.appName,"packageName":pendingAction.packageName}}',
            '  * Decline/dismiss/later -> {"type":"CANCEL_ACTION","payload":{}}',
            'NEVER claim the action already succeeded before the client executes it.',
          ]
        : [];
    const prompt = [
        `Current time: ${getIstNow()}`,
        ...(profileContext ? [profileContext] : []),
        `Speaker: ${speaker} | isAwake: ${isAwake}`,
        ...(activeContext?.activeApp ? [`ACTIVE FOREGROUND APP: ${activeContext.activeApp} (keep in-app queries like "search X" inside this app)`] : []),
        ...(activeContext?.screenShareActive ? [`SCREEN SHARE: ACTIVE (mode=${activeContext.screenShareMode || "screen"}, frameAgeMs=${activeContext.frameAgeMs ?? -1}) — for visual questions ("screen par kya dikh raha hai?" / "what's on screen"), emit SCREEN_QUERY with reply="".`] : []),
        ...(activeContext?.cameraActive ? [`CAMERA: ACTIVE (facing=${activeContext.cameraFacing || "back"}, activeSource=${activeContext.activeSource || "camera"}, frameAgeMs=${activeContext.frameAgeMs ?? -1}) — for visual questions ("mere saamne kya hai?", "ye kya hai?", "ye kya pakda hua hai?", "what do you see?"), emit SCREEN_QUERY with reply="".`] : []),
        ...(activeContext?.lastVisionSummary ? [`LAST VISION OBSERVATION: "${activeContext.lastVisionSummary}" (use for follow-up questions like "isme kya likha hai?" or "wahan tap karo")`] : []),
        ...(Array.isArray(recentTurns) && recentTurns.length > 0
            ? [
                "Recent Conversation (for slot-filling / follow-up context):",
                ...recentTurns.slice(-6).map((t) => `${t.role === "assistant" ? "Flow" : "User"}: ${t.text}`),
              ]
            : []),
        ...pendingHint,
        'Listen to this audio clip. Assistant name: "Flow". Return STRICT raw JSON only (no markdown):',
        '{"transcript":"...","intent":"addressed_to_ai"|"side_conversation"|"noise","emotion":"neutral"|"happy"|"curious"|"empathetic"|"playful"|"focused","avatarAction":"none"|"raise_hand"|"jump"|"laugh"|"wave"|"nod"|"shrug"|"bow","important_memory":null|"...","reply":"...","action":null|{...}}',
        'avatarAction: set when user asks Megumi to do an emote (e.g. "raise your hand", "jump", "laugh", "wave", "bow", "shrug") or when it naturally fits the reply tone; else "none".',
        'Intent rules:',
        '- "addressed_to_ai": calls Flow/FlowOS, asks a direct AI/info question (e.g. "who is PM of India", "what time is it", "play song"), or responds directly while isAwake=true.',
        '- "side_conversation": talking to a friend/another person nearby, calling someone else, background dialogue, TV/reels. Set reply="", action=null.',
        '- "noise": silence, cough, music, typing, short unclear blip, or unintelligible sound. Set transcript="", reply="", important_memory=null, action=null.',
        'If the audio is noisy, silent, cut off, or unclear, return transcript: "", intent: "noise", action: null. NEVER invent or guess an assistant command (like setting an alarm or playing music) that you did not clearly hear.',
        'For device actions (SEND_WHATSAPP, CONFIRM_ACTION, CALL_WHATSAPP, SET_ALARM, OPEN_APP, PLAYSTORE_INSTALL, SCROLL), NEVER claim the action is already sent/completed, AND STRICTLY align your spoken reply with the ACTUAL emitted action:',
    '  * If you emit OPEN_APP only, say ONLY that you are opening that app — NEVER promise tapping, searching, selecting a chat, or installing.',
    '  * If user asks to open Play Store AND search/install an app, emit PLAYSTORE_INSTALL (not OPEN_APP).',
    '  * If user asks to open WhatsApp AND select a chat / send a message, emit SEND_WHATSAPP (not OPEN_APP).',
    '  * If user asks to search inside the currently active app (e.g. "search X" while ACTIVE APP is Play Store), emit the in-app action (PLAYSTORE_INSTALL / PLAY_YOUTUBE / etc.) — NEVER OPEN_APP("Google").',
    '  * If you emit SCREEN_QUERY, NEVER guess what is on screen (no "home screen", no app name) — return reply: "" so Vision answers accurately without contradicting itself.',
        'important_memory: concise 1-sentence fact ONLY if speech contains plans, deadlines, tasks, preferences, decisions, or names/dates worth remembering; else null.',
        'reply: populate ONLY when intent="addressed_to_ai". ' + buildAudioShotDepthRule({ companionPrefs, replyLangOverride }),
        ACTION_SCHEMA_HINT,
        `Saved Memories (${memories.length}, cite ONLY if relevant or conflict):`,
        formatMemories(memories),
    ].join("\n");

    const { output, modelName, geminiMs } = await runWithHedgedChain({
        models: buildModelChain(true),
        label: "audio-shot",
        timeoutsMs: [7500, 8500],
        hedgeDelayMs: 2600,
        bytes: buffer.length,
        signal,
        isFallbackError,
        withTimeout,
        fallbackChain: runWithChain,
        runner: async (modelName, reqSignal) => {
            const model = genAI.getGenerativeModel({
                model: modelName,
                systemInstruction: SYSTEM_INSTRUCTION,
                generationConfig: { maxOutputTokens: 2048, temperature: 0.35 },
            });
            const result = await model.generateContent(
                [{ text: prompt }, { inlineData: { mimeType: mimeType || "audio/m4a", data: base64Audio } }],
                reqSignal ? { signal: reqSignal } : undefined
            );
            return result?.response?.text?.()?.trim() || "";
        },
    });

    const parsed = parseJsonReply(output);
    const isScreenQuery = parsed.action?.type === "SCREEN_QUERY";
    const silent = parsed.intent !== "addressed_to_ai" || (!isScreenQuery && (!parsed.reply || parsed.reply.toUpperCase() === "SILENT"));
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
    const depth = classifyResponseDepth({ text, speaker });
    const prompt = [
        `Current time: ${getIstNow()}`,
        depth.promptRule,
        ...(profileContext ? [profileContext] : []),
        `Speaker: ${speaker}`,
        `Utterance: "${text}"`,
        `Calendar: ${calendarContext ? String(calendarContext).trim() : "None."}`,
        'Return STRICT raw JSON only: {"reply":"...","emotion":"neutral"|"happy"|"curious"|"empathetic"|"playful"|"focused","avatarAction":"none"|"raise_hand"|"jump"|"laugh"|"wave"|"nod"|"shrug"|"bow","action":null|{...}}.',
        ACTION_SCHEMA_HINT,
        `Saved Memories (${memories.length}, cite ONLY if directly relevant):`,
        formatMemories(memories),
    ].join("\n");

    const { output: rawText, modelName } = await runWithChain({
        models: buildModelChain(false),
        label: "Used",
        runner: async (model) => {
            const isGemma = model.toLowerCase().startsWith("gemma-");
            const cfg = { model, generationConfig: { maxOutputTokens: Math.max(maxOutputTokens, depth.maxOutputTokens), temperature: 0.3 } };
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
export const generateProactiveCheckIn = async ({ memories = [], weatherSummary = "", recentReplies = [], calendarContext = "" }) => {
    const genAI = getClient();
    const recentBlock = recentReplies.length > 0 ? recentReplies.slice(0, 5).map((r, i) => `${i + 1}. "${r}"`).join("\n") : "(None.)";
    const prompt = [
        `Current time: ${getIstNow()}`,
        `Current weather (mention ONLY if notable): ${weatherSummary || "Unavailable."}`,
        ...(calendarContext ? [`Upcoming Calendar Events:\n${calendarContext}`] : []),
        "- NEVER give random trivia/geography facts. NEVER repeat time, temperature, or Recent Replies.",
        '- Return exact word "SILENT" unless genuine time-sensitive reminder, upcoming calendar event, notable weather, or warm time-of-day check-in (max 15–18 words).',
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

/**
 * Generates a fresh, natural 1-sentence (<= 16 words) session-start greeting via Gemini
 * using live device & memory context. Strictly capped at timeoutMs (default 2500ms).
 */
export const generateSessionGreeting = async ({
    profileContext = "",
    memories = [],
    deviceContext = {},
    language = "en",
    timeoutMs = 2500,
    signal = null,
} = {}) => {
    const genAI = getClient();
    const bat = typeof deviceContext?.batteryPct === "number" && deviceContext.batteryPct > 0
        ? `${deviceContext.batteryPct}%${deviceContext.isCharging ? " (charging)" : ""}`
        : "unknown";
    const audioSrc = String(deviceContext?.audioSource || "phone");
    const langHint = language === "hi"
        ? "Reply in natural warm Roman Hinglish (Latin script ONLY, never Devanagari)."
        : "Reply in crisp, friendly English (or natural light Hinglish if user profile prefers Hindi).";
    const prompt = [
        `Current IST time: ${getIstNow()}`,
        ...(profileContext ? [profileContext] : []),
        `Device: battery=${bat}, audio=${audioSrc}`,
        `Recent memories/tasks (reference ONE only if truly relevant, never force it):`,
        formatMemories(memories.slice(0, 4)),
        langHint,
        "Greet the user as FlowOS starting a live voice session.",
        "STRICT: exactly 1 short, natural, non-robotic spoken sentence (max 14-16 words). No quotes, markdown, emojis, or explanations.",
    ].join("\n");

    const modelName = buildModelChain(false)[0];
    const isGemma = modelName.toLowerCase().startsWith("gemma-");
    const cfg = { model: modelName, generationConfig: { maxOutputTokens: 48, temperature: 0.7 } };
    if (!isGemma) cfg.systemInstruction = SYSTEM_INSTRUCTION;

    const startedAt = Date.now();
    const instance = genAI.getGenerativeModel(cfg);
    const result = await withTimeout(
        instance.generateContent(isGemma ? `${SYSTEM_INSTRUCTION}\n\n${prompt}` : prompt),
        timeoutMs,
        `session_greeting (${modelName})`,
        signal
    );
    const raw = String(result?.response?.text?.() || "")
        .replace(/[`*_#]+/g, "")
        .replace(/^["']+|["']+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
    const words = raw.split(/\s+/).filter(Boolean);
    const trimmed = words.length > 18 ? `${words.slice(0, 16).join(" ").replace(/[,;:\-]+$/, "")}.` : raw;
    if (!trimmed || /^silent$/i.test(trimmed)) {
        throw new Error("Empty greeting output");
    }
    return { reply: trimmed, model: modelName, ms: Date.now() - startedAt, words: trimmed.split(/\s+/).length };
};
