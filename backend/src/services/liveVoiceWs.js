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

        ws.on("message", async (data, isBinary) => {
            if (!isBinary) return;
            const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
            if (buffer.length < 1000) return;

            const startedAt = Date.now();
            try {
                const [userDoc, profileFacts, recentChat] = await Promise.all([
                    userId !== DEV_USER_ID
                        ? User.findById(userId).select("name dob gender city address occupation bio").lean().catch(() => null)
                        : Promise.resolve(null),
                    MemoryChunk.find({ userId, category: "profile" }).limit(18).select("text speaker type").lean(),
                    MemoryChunk.find({ userId, category: { $ne: "profile" } }).sort({ createdAt: -1 }).limit(5).select("text speaker type").lean(),
                ]);

                const profileContext = buildUserProfileContext(userDoc);
                const memories = [...profileFacts, ...recentChat];

                const shot = await respondFromAudio(buffer, "audio/wav", memories, "owner", profileContext, true);
                if (!shot.transcript || shot.intent === "noise") return;

                safeSend(ws, { type: "transcript", text: shot.transcript });

                if (shot.intent !== "addressed_to_ai" || !shot.reply) return;

                safeSend(ws, {
                    type: "reply",
                    text: shot.reply,
                    action: shot.action?.type || null,
                    params: shot.action?.payload || {},
                });

                const audioBase64 = await synthesizeSpeechBase64(shot.reply);
                if (audioBase64) {
                    safeSend(ws, { type: "audio", data: audioBase64 });
                }

                console.log(
                    `[liveVoiceWs] userId=${userId} bytes=${buffer.length} gemini_ms=${shot.geminiMs} total_ms=${Date.now() - startedAt} action=${shot.action?.type || "none"}`
                );
            } catch (err) {
                console.warn("[liveVoiceWs] Processing error:", err?.message);
                safeSend(ws, { type: "error", message: err?.message || "Voice processing failed." });
            }
        });

        ws.on("close", () => {
            console.log(`[liveVoiceWs] Disconnected userId=${userId}`);
        });
    });

    console.log(`[liveVoiceWs] WebSocket listening on ${WS_PATH}`);
    return wss;
};
