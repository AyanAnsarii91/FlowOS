import jwt from "jsonwebtoken";
import { WebSocketServer } from "ws";

import MemoryChunk from "../models/MemoryChunk.js";
import User from "../models/User.js";
import { getJwtSecret } from "../middleware/authMiddleware.js";
import { buildUserProfileContext } from "../utils/profileContext.js";
import { createStepTimer } from "../utils/stepTimer.js";
import { respondFromAudio } from "./geminiService.js";
import { synthesizeSpeechWithMeta } from "./ttsService.js";

const DEV_USER_ID = "dev-user-01";
const WS_PATH = "/ws/live-voice";
const MIN_WAV_BYTES = 48000; // ~1.5s at 16 kHz, 16-bit mono PCM (drops short ambient clips)
const REPLY_COOLDOWN_MS = 1800; // Ignore immediate post-reply tail/echo frames
const FOLLOW_UP_WINDOW_MS = 25000; // Active follow-up window after a direct turn
const PENDING_ACTION_TTL_MS = 45000; // Slot-filling & draft confirmation TTL (45s)
const MAX_RECENT_TURNS = 6; // Last 4-6 compact turns for context continuity
const STALE_REQUEST_MS = 4000; // Cancel stuck request if a newer audio frame arrives after 4s

const WAKE_WORD_RE = /\bflow\b/i;
const ALARM_INTENT_RE = /\b(alarm|wake\s*me|utha\s*de|utha\s*dena|jaga\s*de)\b|अलार्म|उठा\s*दे|जगा\s*दे/i;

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
        const recentTurns = [];
        let awakeUntil = 0;
        let lastFrameReceivedAt = 0;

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
            if (buffer.length > 120000) {
                console.warn(`[liveVoiceWs] Large audio frame warning bytes=${buffer.length} frame_gap_ms=${frameGapMs}`);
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
            const isAwake = now < awakeUntil;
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
                    recentTurns
                );
                if (isStale() || !shot.transcript || shot.intent === "noise") return;

                safeSend(ws, { type: "transcript", text: shot.transcript });

                if (shot.intent !== "addressed_to_ai") return;
                const isScreenQuery = shot.action?.type === "SCREEN_QUERY";
                if (!isScreenQuery && !shot.reply) return;

                // Dynamic standby gate: bypass wake word when a pendingAction or recent action (<60s) is active
                if (!isAwake && !activePending && !hasRecentAction && !WAKE_WORD_RE.test(shot.transcript)) {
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
                pushTurn("assistant", shot.reply);
                awakeUntil = Date.now() + FOLLOW_UP_WINDOW_MS;
                safeSend(ws, {
                    type: "reply",
                    requestId,
                    text: isScreenQuery ? "" : shot.reply,
                    emotion: shot.emotion || "neutral",
                    avatarAction: shot.avatarAction || "none",
                    action: action?.type || null,
                    params: action?.payload || {},
                });

                const ttsStep = turnTimer.mark();
                // Skip blind audio-shot TTS on SCREEN_QUERY so Vision's real answer speaks immediately (saves 1.4-1.8s)
                const ttsRes = isScreenQuery
                    ? { audioBase64: null, lipSync: null }
                    : await synthesizeSpeechWithMeta(shot.reply, undefined, { action: action?.type });
                const ttsMs = isScreenQuery ? 0 : turnTimer.mark().dt;
                if (isStale()) return;

                if (ttsRes?.audioBase64) {
                    safeSend(ws, { type: "audio", data: ttsRes.audioBase64, lipSync: ttsRes.lipSync || null });
                }
                const sendMs = turnTimer.mark().dt;
                lastReplyAt = Date.now();

                console.log(
                    `[ws:timing] turn=#${requestId} reqId=${requestId} bytes=${buffer.length} frame_gap_ms=${frameGapMs} auth_ctx_ms=${authCtxMs} db_ms=${dbMs} gemini_ms=${shot.geminiMs} tts_ms=${ttsMs} send_ms=${sendMs} dt=${sendMs}ms total=${turnTimer.elapsed()}ms action=${action?.type || "none"}`
                );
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
            clearInterval(pingInterval);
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
