import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { createStepTimer } from "../utils/stepTimer.js";
import { deriveMoodHint, parseMp3DurationMs, parseWordBoundaries } from "./ttsMetaUtils.js";

const DEFAULT_HI_VOICE = "hi-IN-SwaraNeural";
const DEFAULT_EN_VOICE = "en-IN-NeerjaNeural";
const TTS_FORMAT =
    OUTPUT_FORMAT.AUDIO_16KHZ_32KBITRATE_MONO_MP3 ||
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3;
const TTS_TIMEOUT_MS = 2500;
const TTS_RETRY_TIMEOUT_MS = 3200;
const TTS_MAX_ATTEMPTS = 2; // Initial attempt + 1 fast retry
const TTS_CACHE_MAX = 40;
const TTS_CACHE_MAX_LEN = 80;
const ttsCache = new Map(); // key -> { audioBase64, lipSync }
const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

const selectVoice = (text, lang) => {
    const isHindi =
        lang === "hi" ||
        String(lang || "").toLowerCase().startsWith("hi-") ||
        DEVANAGARI_REGEX.test(text);

    return isHindi
        ? process.env.TTS_VOICE_HI || DEFAULT_HI_VOICE
        : process.env.TTS_VOICE_EN || DEFAULT_EN_VOICE;
};

const warmClients = new Map();

const getWarmClient = async (voice) => {
    const existing = warmClients.get(voice);
    if (existing) return { tts: existing, reused: true };
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, TTS_FORMAT, { wordBoundaryEnabled: true });
    warmClients.set(voice, tts);
    return { tts, reused: false };
};

const dropWarmClient = (voice) => {
    const existing = warmClients.get(voice);
    if (!existing) return;
    warmClients.delete(voice);
    try { existing.close(); } catch { /* safe ignore */ }
};

const drainMetadata = async (metadataStream) => {
    if (!metadataStream) return [];
    const chunks = [];
    try {
        for await (const chunk of metadataStream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
    } catch {
        // Metadata must never break audio synthesis
    }
    return chunks;
};

const runTtsAttempt = async (cleaned, voice, attempt = 1) => {
    const timer = createStepTimer("tts-attempt");
    let timeoutId = null;
    let socketConnectMs = 0;
    let synthMs = 0;
    let failed = false;

    const work = (async () => {
        const { tts, reused } = await getWarmClient(voice);
        socketConnectMs = reused ? 0 : timer.mark().dt;
        const { audioStream, metadataStream } = tts.toStream(cleaned);

        const audioChunks = [];
        const audioDone = (async () => {
            for await (const chunk of audioStream) {
                audioChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
        })();
        const metaDone = drainMetadata(metadataStream);

        await Promise.all([audioDone, metaDone]);
        const metaChunks = await metaDone;
        synthMs = timer.mark().dt;

        if (audioChunks.length === 0) {
            return { base64: null, bytes: 0, durationMs: 0, wordBoundaries: [], socketConnectMs, synthMs };
        }
        const buf = Buffer.concat(audioChunks);
        const durationMs = parseMp3DurationMs(buf, TTS_FORMAT.includes("48KBITRATE") ? 48 : 32);
        const wordBoundaries = parseWordBoundaries(metaChunks);
        return {
            base64: buf.toString("base64"),
            bytes: buf.length,
            durationMs,
            wordBoundaries,
            socketConnectMs,
            synthMs,
        };
    })();

    const baseMs = attempt > 1 ? TTS_RETRY_TIMEOUT_MS : TTS_TIMEOUT_MS;
    const timeoutMs = Math.max(baseMs, Math.min(18000, Math.round(cleaned.length * 14)));
    const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(
            () => reject(new Error(`TTS timed out after ${timeoutMs}ms`)),
            timeoutMs
        );
    });

    try {
        return await Promise.race([work, timeout]);
    } catch (err) {
        failed = true;
        throw err;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (failed) dropWarmClient(voice);
    }
};

/**
 * Synthesizes speech + exact lip-sync metadata ({ durationMs, wordBoundaries, text, mood, energy })
 * using free Microsoft Edge neural TTS with isolated warm WebSocket reuse.
 */
export const synthesizeSpeechWithMeta = async (text, lang, hintCtx = {}) => {
    const cleaned = String(text || "").trim();
    if (!cleaned) return { audioBase64: null, mimeType: null, lipSync: null };

    const timer = createStepTimer("tts");
    const voice = selectVoice(cleaned, lang);
    const cacheKey = `${voice}|${cleaned}`;
    const { mood, energy } = deriveMoodHint(cleaned, hintCtx);

    if (cleaned.length <= TTS_CACHE_MAX_LEN && ttsCache.has(cacheKey)) {
        const hit = ttsCache.get(cacheKey);
        ttsCache.delete(cacheKey);
        ttsCache.set(cacheKey, hit); // refresh LRU order
        const bytes = Math.round((hit.audioBase64.length * 3) / 4);
        const lipSync = { ...hit.lipSync, mood, energy };
        console.log(
            `[ttsService] cache=hit voice=${voice} chars=${cleaned.length} bytes=${bytes} dur_ms=${lipSync.durationMs} words=${lipSync.wordBoundaries.length} socket_connect_ms=0 synth_ms=0 retry_count=0 ${timer.mark().fmt}`
        );
        return { audioBase64: hit.audioBase64, mimeType: "audio/mpeg", lipSync };
    }

    let lastError = null;

    for (let attempt = 1; attempt <= TTS_MAX_ATTEMPTS; attempt += 1) {
        try {
            const res = await runTtsAttempt(cleaned, voice, attempt);
            const audioBase64 = res?.base64 || null;
            if (audioBase64) {
                const baseLipSync = {
                    durationMs: res.durationMs || 0,
                    wordBoundaries: Array.isArray(res.wordBoundaries) ? res.wordBoundaries : [],
                    text: cleaned,
                    source: res.wordBoundaries?.length > 0 ? "tts_meta" : "duration_only",
                    mood,
                    energy,
                };
                if (cleaned.length <= TTS_CACHE_MAX_LEN) {
                    ttsCache.set(cacheKey, { audioBase64, lipSync: baseLipSync });
                    if (ttsCache.size > TTS_CACHE_MAX) {
                        ttsCache.delete(ttsCache.keys().next().value);
                    }
                }
                console.log(
                    `[ttsService] cache=miss voice=${voice} chars=${cleaned.length} bytes=${res.bytes} dur_ms=${baseLipSync.durationMs} words=${baseLipSync.wordBoundaries.length} socket_connect_ms=${res.socketConnectMs} synth_ms=${res.synthMs} retry_count=${attempt - 1} ${timer.mark().fmt}`
                );
                return { audioBase64, mimeType: "audio/mpeg", lipSync: baseLipSync };
            }
            dropWarmClient(voice);
        } catch (error) {
            lastError = error;
            dropWarmClient(voice);
            console.warn(`[ttsService] Attempt ${attempt}/${TTS_MAX_ATTEMPTS} failed (${voice}): ${error.message} ${timer.mark().fmt}`);
        }
        if (attempt < TTS_MAX_ATTEMPTS) {
            await new Promise((r) => setTimeout(r, 90));
        }
    }

    console.warn(`[ttsService] Giving up (${voice}): ${lastError?.message || "Unknown error"}`);
    return { audioBase64: null, mimeType: null, lipSync: null };
};

/**
 * Backward-compatible helper returning only the MP3 base64 string.
 */
export const synthesizeSpeechBase64 = async (text, lang) => {
    const res = await synthesizeSpeechWithMeta(text, lang);
    return res?.audioBase64 || null;
};

const WAKE_GREETING_TEXT = "Hey! I'm listening.";
let cachedWakeAudio = null;
let wakeCachePromise = null;

export const getCachedWakeGreetingInstant = () => {
    if (!cachedWakeAudio && !wakeCachePromise) {
        getCachedWakeGreeting().catch(() => {});
    }
    return {
        text: WAKE_GREETING_TEXT,
        audioBase64: cachedWakeAudio || null,
        audioMimeType: cachedWakeAudio ? "audio/mpeg" : null,
    };
};

export const getCachedWakeGreeting = async () => {
    if (cachedWakeAudio) {
        return { text: WAKE_GREETING_TEXT, audioBase64: cachedWakeAudio, audioMimeType: "audio/mpeg" };
    }
    if (!wakeCachePromise) {
        wakeCachePromise = synthesizeSpeechBase64(WAKE_GREETING_TEXT, "en")
            .then((audio) => {
                if (audio) cachedWakeAudio = audio;
                return audio;
            })
            .finally(() => {
                wakeCachePromise = null;
            });
    }
    const audioBase64 = await wakeCachePromise;
    return {
        text: WAKE_GREETING_TEXT,
        audioBase64: audioBase64 || null,
        audioMimeType: audioBase64 ? "audio/mpeg" : null,
    };
};
