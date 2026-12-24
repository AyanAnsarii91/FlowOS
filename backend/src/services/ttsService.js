import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

const DEFAULT_HI_VOICE = "hi-IN-SwaraNeural";
const DEFAULT_EN_VOICE = "en-IN-NeerjaNeural";
const TTS_FORMAT =
    OUTPUT_FORMAT.AUDIO_16KHZ_32KBITRATE_MONO_MP3 ||
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3;
const TTS_TIMEOUT_MS = 5000;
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

/**
 * Synthesizes speech into an MP3 base64 string using free Microsoft Edge neural TTS.
 * Returns null gracefully on timeout or failure so the mobile app falls back to expo-speech.
 */
export const synthesizeSpeechBase64 = async (text, lang) => {
    const cleaned = String(text || "").trim();
    if (!cleaned) return null;

    const voice = selectVoice(cleaned, lang);
    const tts = new MsEdgeTTS();

    let timeoutId = null;

    const work = (async () => {
        await tts.setMetadata(voice, TTS_FORMAT);
        const { audioStream } = tts.toStream(cleaned);

        const chunks = [];
        for await (const chunk of audioStream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }

        if (chunks.length === 0) return null;
        return Buffer.concat(chunks).toString("base64");
    })();

    const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(
            () => reject(new Error(`TTS timed out after ${TTS_TIMEOUT_MS}ms`)),
            TTS_TIMEOUT_MS
        );
    });

    try {
        const base64 = await Promise.race([work, timeout]);
        if (base64) {
            console.log(`[ttsService] Synthesized via ${voice} (${Math.round((base64.length * 3) / 4 / 1024)} KB)`);
        }
        return base64;
    } catch (error) {
        console.warn(`[ttsService] Failed (${voice}): ${error.message}`);
        return null;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
        try {
            tts.close();
        } catch {
            // Safe ignore on already-closed socket
        }
    }
};

const WAKE_GREETING_TEXT = "Hey! I'm listening.";
let cachedWakeAudio = null;
let wakeCachePromise = null;

/**
 * Returns the cached wake greeting MP3 instantly without ever blocking on TTS synthesis.
 * If warm-up has not completed yet, triggers it in the background and returns audioBase64: null.
 */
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

/**
 * Lazily synthesizes and caches the short bare wake-up greeting MP3 in memory.
 */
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
