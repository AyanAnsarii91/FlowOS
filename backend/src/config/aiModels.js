/**
 * Centralized AI model configuration.
 * Flipped primary to gemini-3.1-flash-lite (won 9/16 turns at 1.59-2.27s vs 3.5-flash-lite timeouts).
 */
export const VOICE_MODEL_PRIMARY =
    process.env.GEMINI_AUDIO_MODEL || "gemini-3.1-flash-lite";
export const VOICE_MODEL_FALLBACK =
    process.env.GEMINI_AUDIO_FALLBACK_MODEL || "gemini-3.5-flash-lite";

export const VISION_MODEL_PRIMARY =
    process.env.GEMINI_VISION_MODEL || "gemini-3.1-flash-lite";
export const VISION_MODEL_FALLBACK =
    process.env.GEMINI_VISION_FALLBACK_MODEL || "gemini-3.5-flash-lite";

export const TEXT_MODEL_PRIMARY =
    process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
export const TEXT_MODEL_FALLBACKS = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemma-4-31b-it",
];

export const PROACTIVE_MODEL_PRIMARY =
    process.env.GEMINI_PROACTIVE_MODEL || TEXT_MODEL_PRIMARY;
