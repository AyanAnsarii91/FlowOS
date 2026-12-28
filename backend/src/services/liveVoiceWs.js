import jwt from "jsonwebtoken";
import { WebSocketServer } from "ws";

import MemoryChunk from "../models/MemoryChunk.js";
import User from "../models/User.js";
import { getJwtSecret } from "../middleware/authMiddleware.js";
import { buildUserProfileContext } from "../utils/profileContext.js";
import { createStepTimer } from "../utils/stepTimer.js";
import { clearAmbientForUser, flushAmbientBatchForUser } from "./ambientSyncHelper.js";
import { generateSessionGreeting, respondFromAudio } from "./geminiService.js";
import { synthesizeSpeechWithMeta } from "./ttsService.js";
import { classifyResponseDepth, splitSpeechChunks } from "./companion/responsePolicy.js";

const DEV_USER_ID = "dev-user-01";
const WS_PATH = "/ws/live-voice";
const MIN_WAV_BYTES = 48000; // ~1.5s at 16 kHz, 16-bit mono PCM (drops short ambient clips)
const REPLY_COOLDOWN_MS = 1800; // Ignore immediate post-reply tail/echo frames
const FOLLOW_UP_WINDOW_MS = 7000; // Active follow-up window after a direct turn / greeting
const GREETING_LLM_TIMEOUT_MS = 2500;
const GREETING_CONFIG_WAIT_MS = 220;
const PENDING_ACTION_TTL_MS = 45000; // Slot-filling & draft confirmation TTL (45s)
const MAX_RECENT_TURNS = 6; // Last 4-6 compact turns for context continuity
const STALE_REQUEST_MS = 4000; // Cancel stuck request if a newer audio frame arrives after 4s
const MEDIA_PLAYBACK_PKG_RE = /(?:com\.instagram\.android|com\.google\.android\.youtube|com\.spotify\.music|com\.netflix\.mediaclient|com\.amazon\.avod\.thirdpartyclient)/i;
const MAX_AUDIO_WARN_BYTES = 160000;

export const shouldRequireWakeDuringMedia = ({ activeApp = "", wakeGateEnabled = true, isAwake = false, hasPendingAction = false, hasRecentAction = false } = {}) => {
    if (!wakeGateEnabled || isAwake || hasPendingAction) return false;
    if (MEDIA_PLAYBACK_PKG_RE.test(String(activeApp || ""))) {
        // Ignore 45s hasRecentAction grace when Reels/YouTube/Spotify audio is playing in foreground
        return true;
    }
    return !hasRecentAction;
};

const WAKE_WORD_RE = /^(?:(?:ok(?:ay)?|uh+|um+|haan|sun(?:o)?)\s+)?(?:(?:hey|hi|hello|oye)\s+(?:flow\s*os|flowos|flow|flo|floor)\b|(?:high|i)\s+(?:flow|flo|floor)\b|(?:flow\s*os|flowos|flo\s*os|low\s*os)\b|(?:हे|हाय|हाई|हैलो)\s*(?:फ्लो\s*ओ\s*एस|फ्लोओएस|फ्लो)(?:\s+|[,.:;!?।]+|$))/i;
const SOLO_FLOW_RE = /^(?:(?:ok(?:ay)?|uh+|um+|haan)\s+)?(?:flow|फ्लो)(?:\s+|[,.:;!?।]+|$)/i;
const SOLO_FLOW_BLOCK_RE = /\b(?:cash\s+flow|work\s+flow|workflow|air\s+flow|water\s+flow|data\s+flow|go\s+with\s+the\s+flow)\b/i;
const SENSITIVE_AMBIENT_RE = /\b(?:otp|pin|cvv|password|passcode|secret|aadhaar|aadhar|pan\s*card|bank\s*account|ifsc|upi\s*pin)\b|\b\d{6}\b|\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/i;
const TASK_AMBIENT_RE = /\b(?:remind|deadline|submit|assignment|exam|project|deploy|buy|call|meeting|schedule|todo|task|tomorrow|kal|parso|yaad)\b|कल|याद|मीटिंग|एग्जाम/i;
const ALARM_INTENT_RE = /\b(alarm|wake\s*me|utha\s*de|utha\s*dena|jaga\s*de)\b|अलार्म|उठा\s*दे|जगा\s*दे/i;

const BARGE_STOP_RE = /^(?:stop|ruko|bas|cancel|quiet|chup|band\s+karo|pause)[.!\s]*$/i;
const ECHO_TTL_MS = 10000;

/**
 * Pure outbound-TTS echo detector (exported for unit tests).
 * Rejects transcripts with >= 65% token overlap against FlowOS's last 2 spoken replies
 * within 10s while preserving intentional short barge-in commands ("stop", "ruko", "bas").
 */
export const isSelfEchoTranscript = (transcript = "", recentSpoken = [], nowMs = Date.now()) => {
    const clean = String(transcript || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    if (!clean || BARGE_STOP_RE.test(clean)) return false;
    const tTokens = clean.split(" ").filter((w) => w.length >= 2);
    if (tTokens.length < 3) return false;
    const list = Array.isArray(recentSpoken) ? recentSpoken : [];
    for (const entry of list) {
        if (!entry || !entry.text || nowMs - (Number(entry.ts) || 0) > ECHO_TTL_MS) continue;
        const rSet = new Set(String(entry.text).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2));
        if (!rSet.size) continue;
        let hits = 0;
        for (const tok of tTokens) if (rSet.has(tok)) hits += 1;
        if (hits / tTokens.length >= 0.65) return true;
    }
    return false;
};

const matchesOnlineWake = (text, strictness = "standard") => {
    const s = String(text || "").trim();
    if (!s) return false;
    if (WAKE_WORD_RE.test(s)) return true;
    return strictness !== "strict" && !SOLO_FLOW_BLOCK_RE.test(s) && SOLO_FLOW_RE.test(s);
};

let activeWssRef = null;
export const getActiveWsCount = () => {
    if (!activeWssRef?.clients) return 0;
    let count = 0;
    for (const c of activeWssRef.clients) {
        if (c && c.readyState === 1) count += 1;
    }
    return count;
};

const resolveWsUserId = (reqUrl) => {
    try {
        const parsed = new URL(reqUrl || "/", "http://localhost");
        const token = parsed.searchParams.get("token");
        if (!token) return DEV_USER_ID;
        const decoded = jwt.verify(token, getJwtSecret());
        return String(decoded.sub || decoded.id || DEV_USER_ID);
    } catch {
        return null;
    }
};

const safeSend = (ws, payload) => {
    if (ws.readyState === 1) {
        ws.send(JSON.stringify(payload));
    }
};

/**
 * Attaches a real-time WebSocket endpoint at /ws/live-voice to the HTTP server.
 * Receives binary WAV audio frames from FlowVoiceService.kt and streams back
 * transcript, reply + action, and synthesized base64 MP3 audio.
 */
export const attachLiveVoiceWs = (server) => {
    const wss = new WebSocketServer({ server, path: WS_PATH });
    activeWssRef = wss;

    wss.on("connection", (ws, req) => {
        const userId = resolveWsUserId(req.url);
        if (!userId) {
            safeSend(ws, { type: "error", message: "Invalid JWT token." });
            ws.close(4001, "Unauthorized");
            return;
        }

        console.log(`[liveVoiceWs] Connected userId=${userId}`);

        // Keep-alive ping/pong (~28s) so Render/TLS reverse proxies don't drop idle sockets
        ws.isAlive = true;
        ws.on("pong", () => { ws.isAlive = true; });
        const pingInterval = setInterval(() => {
            if (ws.readyState !== 1) return;
            if (ws.isAlive === false) {
                console.warn(`[liveVoiceWs] Terminating stale socket userId=${userId}`);
                ws.terminate();
                return;
            }
            ws.isAlive = false;
            try { ws.ping(); } catch { /* safe ignore */ }
        }, 28000);

        let currentRequestId = 0;
        let currentStartedAt = 0;
        let currentAbortController = null;
        let lastReplyAt = 0;
        let lastActionAt = 0;
        let pendingAction = null;
        let activeContext = null;
        let visualLoopActive = false;
        const recentTurns = [];
        const recentSpokenReplies = [];
        let awakeUntil = 0;
        let lastFrameReceivedAt = 0;
        let wakeConfig = {
            wakeGateEnabled: true,
            wakeStrictness: "standard",
            ambientMemoryEnabled: true,
            sessionGreetingEnabled: true,
            followupWindowMs: FOLLOW_UP_WINDOW_MS,
            batteryPct: -1,
            isCharging: false,
            audioSource: "phone",
            language: "en",
            skipTts: false,
            replyLangOverride: null,
            companionPrefs: null,
        };
        const ambientBatch = [];
        let wsClosed = false;
        let resolveFirstConfig = null;
        const firstConfigPromise = new Promise((resolve) => { resolveFirstConfig = resolve; });

        const pushWakeState = (nextState, untilMs = 0) => {
            safeSend(ws, { type: "wake_state", state: nextState, followupUntilMs: untilMs });
        };

        const flushAmbientBatch = () => flushAmbientBatchForUser(userId, ambientBatch);
        const clearAmbientServerData = () => clearAmbientForUser(userId, ambientBatch);

        const buildFallbackGreeting = (userName, topPlanText, batPct, isCharging, lang) => {
            const first = String(userName || "").trim().split(/\s+/)[0] || "";
            const namePart = first && first.length <= 16 ? ` ${first}` : "";
            const lowBat = typeof batPct === "number" && batPct > 0 && batPct <= 25 && !isCharging;
            if (lang === "hi") {
                if (lowBat) return `Namaste${namePart}, battery ${batPct}% hai. Kya jaldi koi madad karoon?`;
                if (topPlanText) return `Welcome back${namePart}. "${String(topPlanText).slice(0, 34)}" par kaam shuru karein?`;
                return `Namaste${namePart}, main ready hoon. Aaj kya help karoon?`;
            }
            if (lowBat) return `Heads up${namePart}, battery is at ${batPct}%. How can I help first?`;
            if (topPlanText) return `Welcome back${namePart}. Want help with ${String(topPlanText).slice(0, 38)}?`;
            return `I'm ready and listening${namePart}. How can I help right now?`;
        };

        // Proactive LLM-generated context-aware greeting on WS connect (<= 2.5s cap, template fallback)
        (async () => {
            try {
                await Promise.race([
                    firstConfigPromise,
                    new Promise((r) => setTimeout(r, GREETING_CONFIG_WAIT_MS)),
                ]);
                if (wsClosed || !wakeConfig.sessionGreetingEnabled) return;

                const [userDoc, profileFacts, recentMems] = await Promise.all([
                    userId !== DEV_USER_ID
                        ? User.findById(userId).select("name dob gender city address occupation bio").lean().catch(() => null)
                        : Promise.resolve(null),
                    MemoryChunk.find({ userId, category: "profile" }).limit(12).select("text speaker type").lean().catch(() => []),
                    MemoryChunk.find({ userId, category: { $ne: "profile" } }).sort({ createdAt: -1 }).limit(5).select("text speaker type").lean().catch(() => []),
                ]);
                if (wsClosed) return;

                const profileContext = buildUserProfileContext(userDoc);
                const topPlan = recentMems.find((m) => m.type === "plan");
                const greetStart = Date.now();
                let greet = "";
                let greetSource = "fallback";
                try {
                    const llmGreet = await generateSessionGreeting({
                        profileContext,
                        memories: [...profileFacts, ...recentMems],
                        deviceContext: {
                            batteryPct: wakeConfig.batteryPct,
                            isCharging: wakeConfig.isCharging,
                            audioSource: wakeConfig.audioSource,
                        },
                        language: wakeConfig.language,
                        timeoutMs: GREETING_LLM_TIMEOUT_MS,
                    });
                    greet = llmGreet.reply;
                    greetSource = "llm";
                } catch (err) {
                    console.warn(`[liveVoiceWs] greeting llm fallback: ${err?.message || err}`);
                    greet = buildFallbackGreeting(userDoc?.name, topPlan?.text, wakeConfig.batteryPct, wakeConfig.isCharging, wakeConfig.language);
                }
                if (wsClosed || !greet) return;
                const greetMs = Date.now() - greetStart;
                const wordCount = greet.split(/\s+/).filter(Boolean).length;
                console.log(`[liveVoiceWs] greeting source=${greetSource} ms=${greetMs} words=${wordCount}`);

                const greetDurMs = Math.max(1500, wordCount * 380);
                awakeUntil = Date.now() + greetDurMs + (wakeConfig.followupWindowMs || FOLLOW_UP_WINDOW_MS);
                pushWakeState("FOLLOWUP_WINDOW", awakeUntil);
                const skipGreetTts = Boolean(wakeConfig.skipTts);
                safeSend(ws, { type: "reply", requestId: 0, text: greet, emotion: "happy", avatarAction: "wave", action: null, params: {}, ...(skipGreetTts ? { ttsSkipped: true } : {}) });
                if (skipGreetTts) { console.log(`[liveVoiceWs] greeting tts_ms=0 tts_skipped=true`); return; }
                const tts = await synthesizeSpeechWithMeta(greet);
                if (wsClosed) return;
                if (tts?.audioBase64) {
                    awakeUntil = Date.now() + (Number(tts?.lipSync?.durationMs) || greetDurMs) + (wakeConfig.followupWindowMs || FOLLOW_UP_WINDOW_MS);
                    pushWakeState("FOLLOWUP_WINDOW", awakeUntil);
                    safeSend(ws, { type: "audio", data: tts.audioBase64, lipSync: tts.lipSync || null });
                }
            } catch { /* non-fatal */ }
        })();

        const pushTurn = (role, text) => {
            const clean = String(text || "").trim().slice(0, 140);
            if (!clean) return;
            recentTurns.push({ role, text: clean });
            while (recentTurns.length > MAX_RECENT_TURNS) recentTurns.shift();
        };

        ws.on("message", async (data, isBinary) => {
            if (!isBinary) {
                try {
                    const msg = JSON.parse(data.toString());
                    if (msg?.type === "pending_action") {
                        pendingAction = msg.pendingAction || null;
                    } else if (msg?.type === "visual_loop_state") {
                        visualLoopActive = Boolean(msg.active);
                        const bumpMs = visualLoopActive ? 45000 : Math.max(12000, wakeConfig.followupWindowMs || FOLLOW_UP_WINDOW_MS);
                        awakeUntil = Math.max(awakeUntil, Date.now() + bumpMs);
                        pushWakeState("FOLLOWUP_WINDOW", awakeUntil);
                    } else if (msg?.type === "clear_ambient") {
                        clearAmbientServerData().catch(() => {});
                    } else if (msg?.type === "wake_config") {
                        wakeConfig = {
                            wakeGateEnabled: msg.wakeGateEnabled !== false,
                            wakeStrictness: msg.wakeStrictness === "strict" ? "strict" : "standard",
                            ambientMemoryEnabled: msg.ambientMemoryEnabled !== false,
                            sessionGreetingEnabled: msg.sessionGreetingEnabled !== false,
                            followupWindowMs: Math.max(5000, Math.min(30000, Number(msg.followupWindowMs) || FOLLOW_UP_WINDOW_MS)),
                            batteryPct: typeof msg.batteryPct === "number" ? msg.batteryPct : wakeConfig.batteryPct,
                            isCharging: msg.isCharging !== undefined ? Boolean(msg.isCharging) : wakeConfig.isCharging,
                            audioSource: msg.audioSource ? String(msg.audioSource).slice(0, 16) : wakeConfig.audioSource,
                            language: msg.language === "hi" ? "hi" : (msg.language === "en" ? "en" : wakeConfig.language),
                            skipTts: msg.skipTts !== undefined ? Boolean(msg.skipTts) : wakeConfig.skipTts,
                            replyLangOverride: msg.replyLangOverride === "en" ? "en" : (msg.replyLangOverride === null ? null : wakeConfig.replyLangOverride),
                            companionPrefs: msg.companionPrefs && typeof msg.companionPrefs === "object" ? msg.companionPrefs : wakeConfig.companionPrefs,
                        };
                        if (resolveFirstConfig) { resolveFirstConfig(); resolveFirstConfig = null; }
                    } else if (msg?.type === "context") {
                        activeContext = {
                            ...(activeContext || {}),
                            ...(msg.activeApp ? { activeApp: String(msg.activeApp).slice(0, 60) } : {}),
                            ...(msg.screenShareActive !== undefined ? { screenShareActive: Boolean(msg.screenShareActive) } : {}),
                            ...(msg.screenShareMode ? { screenShareMode: String(msg.screenShareMode).slice(0, 24) } : {}),
                            ...(msg.cameraActive !== undefined ? { cameraActive: Boolean(msg.cameraActive) } : {}),
                            ...(msg.cameraFacing ? { cameraFacing: String(msg.cameraFacing).slice(0, 12) } : {}),
                            ...(msg.activeSource ? { activeSource: String(msg.activeSource).slice(0, 16) } : {}),
                            ...(msg.frameAgeMs !== undefined ? { frameAgeMs: Number(msg.frameAgeMs) } : {}),
                            ...(msg.lastVisionSummary ? { lastVisionSummary: String(msg.lastVisionSummary).slice(0, 220) } : {}),
                            ts: Date.now(),
                        };
                    }
                } catch { /* ignore malformed control frames */ }
                return;
            }
            const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
            if (buffer.length < MIN_WAV_BYTES) return;
            const now = Date.now();
            const frameGapMs = lastFrameReceivedAt > 0 ? now - lastFrameReceivedAt : 0;
            lastFrameReceivedAt = now;
            if (buffer.length > MAX_AUDIO_WARN_BYTES) {
                console.warn(`[liveVoiceWs] Oversized audio frame bytes=${buffer.length} frame_gap_ms=${frameGapMs}`);
            }
            if (currentAbortController) {
                const ageMs = now - currentStartedAt;
                if (ageMs <= STALE_REQUEST_MS) {
                    console.log(`[liveVoiceWs] Dropped overlapping frame (${buffer.length}B) — fresh request #${currentRequestId} (${ageMs}ms)`);
                    return;
                }
                console.warn(`[liveVoiceWs] Cancelling stale request #${currentRequestId} (${ageMs}ms) for new frame`);
                currentAbortController.abort();
                currentAbortController = null;
            }
            if (now - lastReplyAt < REPLY_COOLDOWN_MS) {
                console.log(`[liveVoiceWs] Dropped echo/cooldown frame (${buffer.length}B)`);
                return;
            }

            const requestId = ++currentRequestId;
            const abortController = new AbortController();
            currentAbortController = abortController;
            currentStartedAt = now;
            const turnTimer = createStepTimer(`turn#${requestId}`);
            const startedAt = now;
            const isAwake = visualLoopActive || now < awakeUntil;
            const authCtxMs = turnTimer.mark().dt;

            const isStale = () => requestId !== currentRequestId || abortController.signal.aborted;

            try {
                console.log(`[ws:recv] turn=#${requestId} bytes=${buffer.length} frame_gap_ms=${frameGapMs} auth_ctx_ms=${authCtxMs} ${turnTimer.elapsed()}ms`);
                const [userDoc, profileFacts, recentChat] = await Promise.all([
                    userId !== DEV_USER_ID
                        ? User.findById(userId).select("name dob gender city address occupation bio").lean().catch(() => null)
                        : Promise.resolve(null),
                    MemoryChunk.find({ userId, category: "profile" }).limit(18).select("text speaker type").lean(),
                    MemoryChunk.find({ userId, category: { $ne: "profile" } }).sort({ createdAt: -1 }).limit(5).select("text speaker type").lean(),
                ]);
                const dbMs = turnTimer.mark().dt;

                if (isStale()) return;

                const profileContext = buildUserProfileContext(userDoc);
                const memories = [...profileFacts, ...recentChat];

                const hasRecentAction = Date.now() - lastActionAt < PENDING_ACTION_TTL_MS;
                if (pendingAction && Date.now() - (pendingAction.ts || 0) >= PENDING_ACTION_TTL_MS) {
                    pendingAction = null;
                }
                const activePending = pendingAction;

                const shot = await respondFromAudio(
                    buffer,
                    "audio/wav",
                    memories,
                    "owner",
                    profileContext,
                    isAwake || Boolean(activePending) || hasRecentAction,
                    abortController.signal,
                    activePending,
                    activeContext && Date.now() - activeContext.ts < 120000 ? activeContext : null,
                    recentTurns,
                    wakeConfig.replyLangOverride,
                    wakeConfig.companionPrefs
                );
                if (isStale() || !shot.transcript || shot.intent === "noise") return;

                if (isSelfEchoTranscript(shot.transcript, recentSpokenReplies, Date.now())) {
                    console.log(`[liveVoiceWs] #${requestId} Dropped self-echo transcript="${shot.transcript}"`);
                    return;
                }

                safeSend(ws, { type: "transcript", text: shot.transcript });

                if (shot.intent !== "addressed_to_ai") return;
                const isScreenQuery = shot.action?.type === "SCREEN_QUERY";
                const isVisualTask = shot.action?.type === "VISUAL_TASK";
                const skipPreTts = isScreenQuery || isVisualTask || Boolean(wakeConfig.skipTts);
                if (!skipPreTts && !shot.reply) return;

                // Dynamic standby gate: bypass wake word when awake or pendingAction; ignore 45s grace during media playback
                const needWake = shouldRequireWakeDuringMedia({
                    activeApp: activeContext?.activeApp || "",
                    wakeGateEnabled: wakeConfig.wakeGateEnabled,
                    isAwake,
                    hasPendingAction: Boolean(activePending),
                    hasRecentAction,
                });
                if (needWake && !matchesOnlineWake(shot.transcript, wakeConfig.wakeStrictness)) {
                    if (wakeConfig.ambientMemoryEnabled && TASK_AMBIENT_RE.test(shot.transcript) && !SENSITIVE_AMBIENT_RE.test(shot.transcript)) {
                        ambientBatch.push(shot.transcript.trim());
                        if (ambientBatch.length >= 4) flushAmbientBatch().catch(() => {});
                    }
                    pushWakeState("AMBIENT_STANDBY", 0);
                    console.log(`[liveVoiceWs] #${requestId} Dropped non-wake standby transcript="${shot.transcript}"`);
                    return;
                }

                // Defense-in-depth: never forward a hallucinated SET_ALARM without explicit alarm intent
                let action = shot.action;
                if (action?.type === "WHATSAPP_SEND") {
                    action = { ...action, type: "SEND_WHATSAPP" };
                }
                if (action?.type === "SET_ALARM" && !ALARM_INTENT_RE.test(shot.transcript)) {
                    console.warn(`[liveVoiceWs] #${requestId} Blocked hallucinated SET_ALARM for transcript="${shot.transcript}"`);
                    action = null;
                }

                if (action?.type === "CONFIRM_ACTION" || action?.type === "CANCEL_ACTION") {
                    pendingAction = null;
                    lastActionAt = Date.now();
                } else if (action?.type === "MODIFY_DRAFT") {
                    pendingAction = {
                        type: "WHATSAPP_DRAFT",
                        contact: activePending?.contact || "",
                        ts: Date.now(),
                    };
                    lastActionAt = Date.now();
                } else if (action?.type === "SEND_WHATSAPP") {
                    const msgText = String(action?.payload?.message || action?.payload?.text || "").trim();
                    const contact = String(action?.payload?.contactName || action?.payload?.contact || activePending?.contact || "").trim();
                    const confirmOnly = Boolean(action?.payload?.confirmBeforeSend || activePending?.confirmBeforeSend);
                    if (!msgText) {
                        // Never dispatch empty SEND_WHATSAPP — store slot-filling pendingAction & ask once
                        pendingAction = {
                            type: "WHATSAPP_MESSAGE_SLOT",
                            contact,
                            confirmBeforeSend: confirmOnly,
                            ts: Date.now(),
                        };
                        console.log(`[liveVoiceWs] #${requestId} Suppressed empty SEND_WHATSAPP — awaiting message slot for "${contact}"`);
                        action = null;
                        lastActionAt = Date.now();
                    } else {
                        if (contact) action.payload.contactName = contact;
                        action.payload.message = msgText;
                        if (confirmOnly) action.payload.confirmBeforeSend = true;
                        pendingAction = null;
                        lastActionAt = Date.now();
                    }
                } else if (action?.type) {
                    if (activePending?.type === "WHATSAPP_MESSAGE_SLOT") pendingAction = null;
                    lastActionAt = Date.now();
                }
                pushTurn("user", shot.transcript);
                if (!isScreenQuery && !isVisualTask && shot.reply) {
                    pushTurn("assistant", shot.reply);
                    recentSpokenReplies.push({ text: shot.reply, ts: Date.now() });
                    while (recentSpokenReplies.length > 2) recentSpokenReplies.shift();
                }
                const postFollowupMs = (isScreenQuery || isVisualTask)
                    ? Math.max(12000, wakeConfig.followupWindowMs || 7000)
                    : (wakeConfig.followupWindowMs || 7000);
                awakeUntil = Date.now() + postFollowupMs;
                pushWakeState("FOLLOWUP_WINDOW", awakeUntil);
                safeSend(ws, {
                    type: "reply", requestId, text: (isScreenQuery || isVisualTask) ? "" : shot.reply,
                    emotion: shot.emotion || "neutral", avatarAction: shot.avatarAction || "none",
                    action: action?.type || null, params: action?.payload || {},
                    ...(wakeConfig.skipTts ? { ttsSkipped: true } : {}),
                });
                const ttsStep = turnTimer.mark();
                const depthInfo = classifyResponseDepth({ text: shot.transcript, hasAction: Boolean(action?.type), defaultDepth: wakeConfig.companionPrefs?.defaultDepth });
                const replyWords = String(shot.reply || "").split(/\s+/).filter(Boolean).length;
                const chunkCount = wakeConfig.skipTts ? splitSpeechChunks(shot.reply).length : 1;
                let ttsMs = 0;
                // FlowVoiceService.kt calls stopReplyPlayback() per "audio" frame — send ONE full MP3 in cloud_neural so essays never self-cut!
                if (!skipPreTts && shot.reply) {
                    const cRes = await synthesizeSpeechWithMeta(shot.reply, undefined, { action: action?.type });
                    if (isStale()) return;
                    if (cRes?.audioBase64) safeSend(ws, { type: "audio", data: cRes.audioBase64, lipSync: cRes.lipSync || null });
                    ttsMs = turnTimer.mark().dt;
                }
                console.log(`[ws:reply] depth=${depthInfo.mode} target_words=${depthInfo.targetWords ?? "auto"} reply_words=${replyWords} chunks=${chunkCount} tts_skipped=${Boolean(wakeConfig.skipTts)}`);
                const sendMs = turnTimer.mark().dt;
                lastReplyAt = Date.now();
                console.log(`[ws:timing] turn=#${requestId} reqId=${requestId} bytes=${buffer.length} frame_gap_ms=${frameGapMs} auth_ctx_ms=${authCtxMs} db_ms=${dbMs} gemini_ms=${shot.geminiMs} tts_ms=${ttsMs}${wakeConfig.skipTts ? " tts_skipped=true" : ""} send_ms=${sendMs} dt=${sendMs}ms total=${turnTimer.elapsed()}ms action=${action?.type || "none"}`);
                void ttsStep;
            } catch (err) {
                if (err?.name === "AbortError" || isStale()) return;
                console.warn(`[liveVoiceWs] #${requestId} Processing error:`, err?.message);
                safeSend(ws, { type: "error", message: "Sorry, I missed that — please say it again." });
            } finally {
                if (currentAbortController === abortController) {
                    currentAbortController = null;
                }
            }
        });

        ws.on("close", () => {
            wsClosed = true;
            clearInterval(pingInterval);
            flushAmbientBatch().catch(() => {});
            if (currentAbortController) {
                currentAbortController.abort();
                currentAbortController = null;
            }
            console.log(`[liveVoiceWs] Disconnected userId=${userId}`);
        });
    });

    console.log(`[liveVoiceWs] WebSocket listening on ${WS_PATH}`);
    return wss;
};
