/**
 * Pure-JS TTS metadata utilities (zero ffmpeg/spawn overhead).
 * Computes exact MP3 duration from MPEG Layer III frame headers (never fake RMS on compressed bytes),
 * parses Edge TTS WordBoundary JSON metadata chunks, and derives zero-latency mood/energy hints.
 */

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES = {
    3: [44100, 48000, 32000, 0], // MPEG-1
    2: [22050, 24000, 16000, 0], // MPEG-2
    0: [11025, 12000, 8000, 0],  // MPEG-2.5
};

/**
 * Walks MPEG Layer III frame headers to calculate exact MP3 playback duration in ms.
 * Falls back cleanly to 32kbps CBR estimate if headers are incomplete.
 */
export const parseMp3DurationMs = (buffer, fallbackBitrateKbps = 32) => {
    if (!buffer || buffer.length < 4) return 0;
    let offset = 0;

    // Skip optional ID3v2 header
    if (buffer.length >= 10 && buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) {
        const tagSize =
            ((buffer[6] & 0x7f) << 21) |
            ((buffer[7] & 0x7f) << 14) |
            ((buffer[8] & 0x7f) << 7) |
            (buffer[9] & 0x7f);
        offset = 10 + tagSize;
    }

    let totalMs = 0;
    let frameCount = 0;

    while (offset + 4 <= buffer.length) {
        if (buffer[offset] !== 0xff || (buffer[offset + 1] & 0xe0) !== 0xe0) {
            offset += 1;
            continue;
        }
        const b1 = buffer[offset + 1];
        const b2 = buffer[offset + 2];
        const versionBits = (b1 >> 3) & 0x03;
        const layerBits = (b1 >> 1) & 0x03;
        const bitrateIdx = (b2 >> 4) & 0x0f;
        const sampleRateIdx = (b2 >> 2) & 0x03;
        const padding = (b2 >> 1) & 0x01;

        // Valid Layer III frame (layerBits === 1), valid version (not 1), valid bitrate/sr
        if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
            offset += 1;
            continue;
        }

        const isV1 = versionBits === 3;
        const bitrateKbps = isV1 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx];
        const sampleRate = SAMPLE_RATES[versionBits]?.[sampleRateIdx] || 0;
        if (!bitrateKbps || !sampleRate) {
            offset += 1;
            continue;
        }

        const samplesPerFrame = isV1 ? 1152 : 576;
        const coeff = isV1 ? 144000 : 72000;
        const frameLen = Math.floor((coeff * bitrateKbps) / sampleRate) + padding;
        if (frameLen < 4 || offset + frameLen > buffer.length) break;

        totalMs += (samplesPerFrame / sampleRate) * 1000;
        frameCount += 1;
        offset += frameLen;
    }

    if (frameCount > 0 && totalMs > 0) {
        return Math.round(totalMs);
    }
    // Safe fallback for CBR Edge TTS output
    return Math.round((buffer.length * 8) / Math.max(8, fallbackBitrateKbps));
};

/**
 * Parses Edge TTS metadataStream buffers into compact WordBoundary entries:
 * [{ text, startMs, endMs }] (converting 100-ns ticks to integer ms).
 */
export const parseWordBoundaries = (rawChunks = []) => {
    if (!Array.isArray(rawChunks) || rawChunks.length === 0) return [];
    const words = [];

    for (const chunk of rawChunks) {
        const str = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk || "");
        if (!str.trim()) continue;
        try {
            const parsed = JSON.parse(str);
            const list = Array.isArray(parsed?.Metadata) ? parsed.Metadata : [parsed];
            for (const item of list) {
                if (item?.Type !== "WordBoundary") continue;
                const d = item.Data || {};
                const text = String(d?.text?.Text || d?.Text || "").trim();
                const offsetTicks = Number(d?.Offset);
                const durTicks = Number(d?.Duration);
                if (!text || !Number.isFinite(offsetTicks)) continue;
                const startMs = Math.max(0, Math.round(offsetTicks / 10000));
                const durMs = Number.isFinite(durTicks) && durTicks > 0 ? Math.round(durTicks / 10000) : 90;
                words.push({ text, startMs, endMs: startMs + durMs });
            }
        } catch {
            // Skip malformed metadata frame without hurting audio
        }
    }

    words.sort((a, b) => a.startMs - b.startMs);
    return words;
};

const ERROR_RE = /\b(sorry|error|fail|failed|nahi ho|couldn't|unable|denied|unavailable|blocked|band hai)\b/i;
const CELEBRATE_RE = /\b(done|ho gaya|bhej diya|sent|installed|started|updated|great|awesome|perfect|set kar diya|khol diya)\b/i;
const GREET_RE = /\b(hey|hi|hello|namaste|good morning|good evening)\b/i;
const THINK_RE = /\b(checking|dekhta hoon|dekh raha|scanning|searching|loading)\b/i;

/**
 * Zero-latency heuristic mood/energy hint from text + action context (no extra LLM call).
 */
export const deriveMoodHint = (text = "", { ok = true, code = "", action = "" } = {}) => {
    const clean = String(text || "").trim();
    const upperCode = String(code || "").toUpperCase();
    const upperAction = String(action || "").toUpperCase();

    if (ok === false || upperCode.includes("FAIL") || upperCode.includes("ERROR") || ERROR_RE.test(clean)) {
        return { mood: "alert", energy: 0.92 };
    }
    if (clean.includes("?")) {
        return { mood: "curious", energy: 1.05 };
    }
    if (clean.includes("!") || CELEBRATE_RE.test(clean) || upperCode.includes("STARTED") || upperCode.includes("DONE")) {
        return { mood: "celebratory", energy: 1.18 };
    }
    if (GREET_RE.test(clean)) {
        return { mood: "warm", energy: 1.12 };
    }
    if (upperAction === "SCREEN_QUERY" || THINK_RE.test(clean)) {
        return { mood: "helpful", energy: 1.0 };
    }
    if (upperAction) {
        return { mood: "confident", energy: 1.08 };
    }
    return { mood: "calm", energy: 1.0 };
};
