import jwt from "jsonwebtoken";
import { WebSocketServer } from "ws";

import MemoryChunk from "../models/MemoryChunk.js";
import User from "../models/User.js";
import { getJwtSecret } from "../middleware/authMiddleware.js";
import { buildUserProfileContext } from "../utils/profileContext.js";
import { respondFromAudio } from "./geminiService.js";
import { synthesizeSpeechBase64 } from "./ttsService.js";

const DEV_USER_ID = "dev-user-01";
const WS_PATH = "/ws/live-voice";
const MIN_WAV_BYTES = 48000; // ~1.5s at 16 kHz, 16-bit mono PCM (drops short ambient clips)
const REPLY_COOLDOWN_MS = 1800; // Ignore immediate post-reply tail/echo frames
const FOLLOW_UP_WINDOW_MS = 25000; // Active follow-up window after a direct turn
const RECENT_ACTION_CONFIRM_MS = 60000; // Allow short send/cancel confirmations after an action
const STALE_REQUEST_MS = 4500; // Cancel stuck request if a newer audio frame arrives after 4.5s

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

        let currentRequestId = 0;
        let currentStartedAt = 0;
        let currentAbortController = null;
        let lastReplyAt = 0;
        let lastActionAt = 0;
        let pendingAction = null;
        let awakeUntil = 0;

        ws.on("message", async (data, isBinary) => {
            if (!isBinary) {
                try {
                    const msg = JSON.parse(data.toString());
                    if (msg?.type === "pending_action") {
                        pendingAction = msg.pendingAction || null;
                    }
                } catch { /* ignore malformed control frames */ }
                return;
            }
            const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
            if (buffer.length < MIN_WAV_BYTES) return;

            const now = Date.now();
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
            const startedAt = now;
            const isAwake = now < awakeUntil;

            const isStale = () => requestId !== currentRequestId || abortController.signal.aborted;

            try {
                const dbStart = Date.now();
                const [userDoc, profileFacts, recentChat] = await Promise.all([
                    userId !== DEV_USER_ID
                        ? User.findById(userId).select("name dob gender city address occupation bio").lean().catch(() => null)
                        : Promise.resolve(null),
                    MemoryChunk.find({ userId, category: "profile" }).limit(18).select("text speaker type").lean(),
                    MemoryChunk.find({ userId, category: { $ne: "profile" } }).sort({ createdAt: -1 }).limit(5).select("text speaker type").lean(),
                ]);
                const dbMs = Date.now() - dbStart;

                if (isStale()) return;

                const profileContext = buildUserProfileContext(userDoc);
                const memories = [...profileFacts, ...recentChat];

                const hasRecentAction = Date.now() - lastActionAt < RECENT_ACTION_CONFIRM_MS;
                const activePending = pendingAction && Date.now() - (pendingAction.ts || 0) < RECENT_ACTION_CONFIRM_MS
                    ? pendingAction
                    : null;

                const shot = await respondFromAudio(
                    buffer,
                    "audio/wav",
                    memories,
                    "owner",
                    profileContext,
                    isAwake || Boolean(activePending) || hasRecentAction,
                    abortController.signal,
                    activePending
                );
                if (isStale() || !shot.transcript || shot.intent === "noise") return;

                safeSend(ws, { type: "transcript", text: shot.transcript });

                if (shot.intent !== "addressed_to_ai" || !shot.reply) return;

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
                } else if (action?.type) {
                    lastActionAt = Date.now();
                }
                awakeUntil = Date.now() + FOLLOW_UP_WINDOW_MS;
                safeSend(ws, {
                    type: "reply",
                    requestId,
                    text: shot.reply,
                    emotion: shot.emotion || "neutral",
                    avatarAction: shot.avatarAction || "none",
                    action: action?.type || null,
                    params: action?.payload || {},
                });

                const ttsStart = Date.now();
                const audioBase64 = await synthesizeSpeechBase64(shot.reply);
                const ttsMs = Date.now() - ttsStart;
                if (isStale()) return;

                const sendStart = Date.now();
                if (audioBase64) {
                    safeSend(ws, { type: "audio", data: audioBase64 });
                }
                const sendMs = Date.now() - sendStart;
                lastReplyAt = Date.now();

                console.log(
                    `[ws:timing] turn=#${requestId} reqId=${requestId} db_ms=${dbMs} gemini_ms=${shot.geminiMs} tts_ms=${ttsMs} send_ms=${sendMs} total_ms=${Date.now() - startedAt} action=${action?.type || "none"}`
                );
            } catch (err) {
                if (err?.name === "AbortError" || isStale()) return;
                console.warn(`[liveVoiceWs] #${requestId} Processing error:`, err?.message);
                safeSend(ws, { type: "error", message: err?.message || "Voice processing failed." });
            } finally {
                if (currentAbortController === abortController) {
                    currentAbortController = null;
                }
            }
        });

        ws.on("close", () => {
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
