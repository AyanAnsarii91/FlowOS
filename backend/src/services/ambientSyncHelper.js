import MemoryChunk from "../models/MemoryChunk.js";
import { byteLengthUtf8, MEMORY_LIMIT_BYTES } from "../utils/personalizeUtils.js";

const MAX_AMBIENT_CHUNKS = 250;
const TASK_AMBIENT_RE = /\b(?:remind|deadline|submit|assignment|exam|project|deploy|buy|call|meeting|schedule|todo|task|tomorrow|kal|parso|yaad|pakka|jaunga|nahi\s+jaunga)\b|कल|याद|मीटिंग|एग्जाम/i;

/**
 * Prunes oldest sessionId="ambient_context" rows (never touches category="profile")
 * to keep ambient chunks <= MAX_AMBIENT_CHUNKS and under the 10 MB MEMORY_LIMIT_BYTES cap.
 */
export const pruneAmbientChunks = async (userId, incomingBytes = 0) => {
    const [ambientRows, allRows] = await Promise.all([
        MemoryChunk.find({ userId, sessionId: "ambient_context", category: { $ne: "profile" } })
            .sort({ createdAt: 1 })
            .select("_id text")
            .lean(),
        MemoryChunk.find({ userId }).select("text").lean(),
    ]);
    let usedBytes = allRows.reduce((sum, r) => sum + byteLengthUtf8(r.text), 0);
    const toDeleteIds = [];
    let remainingAmbient = ambientRows.length;

    for (const row of ambientRows) {
        const overCount = remainingAmbient + 1 > MAX_AMBIENT_CHUNKS;
        const overBytes = usedBytes + incomingBytes > MEMORY_LIMIT_BYTES;
        if (!overCount && !overBytes) break;
        toDeleteIds.push(row._id);
        usedBytes -= byteLengthUtf8(row.text);
        remainingAmbient -= 1;
    }
    if (toDeleteIds.length) {
        await MemoryChunk.deleteMany({ _id: { $in: toDeleteIds }, userId, category: { $ne: "profile" } });
        console.log(`[ambientSyncHelper] ambient_prune deleted=${toDeleteIds.length} userId=${userId}`);
    }
    return usedBytes + incomingBytes <= MEMORY_LIMIT_BYTES;
};

export const flushAmbientBatchForUser = async (userId, ambientBatch) => {
    if (!ambientBatch.length) return;
    const batch = ambientBatch.splice(0, ambientBatch.length);
    for (const rawText of batch) {
        const text = String(rawText || "").trim().slice(0, 220);
        if (!text) continue;
        try {
            const hasRoom = await pruneAmbientChunks(userId, byteLengthUtf8(text));
            if (!hasRoom) {
                console.warn(`[ambientSyncHelper] ambient_rag skipped (500KB cap full) userId=${userId}`);
                continue;
            }
            await MemoryChunk.create({
                userId, text, embedding: [],
                speaker: "owner", type: TASK_AMBIENT_RE.test(text) ? "plan" : "note",
                category: "chat", sessionId: "ambient_context",
            });
        } catch { /* non-fatal */ }
    }
    console.log(`[ambientSyncHelper] ambient_rag synced=${batch.length} userId=${userId}`);
};

export const clearAmbientForUser = async (userId, ambientBatch = []) => {
    ambientBatch.length = 0;
    try {
        const del = await MemoryChunk.deleteMany({
            userId,
            sessionId: "ambient_context",
            category: { $ne: "profile" },
        });
        console.log(`[ambientSyncHelper] ambient_clear deleted=${del.deletedCount} userId=${userId}`);
    } catch { /* non-fatal */ }
};
