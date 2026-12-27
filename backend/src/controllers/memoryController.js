import mongoose from "mongoose";

import MemoryChunk, { MEMORY_SPEAKERS, MEMORY_TYPES } from "../models/MemoryChunk.js";
import { generateEmbedding } from "../services/embeddingService.js";
import {
    byteLengthUtf8,
    computeMemoryStats,
    MEMORY_LIMIT_BYTES,
    PERSONALIZE_FACT_BUILDERS,
} from "../utils/personalizeUtils.js";

/**
 * GET /api/memory — Lists saved memory chunks for the user.
 */
export const getMemories = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { type, category, limit = "100" } = req.query;

        const filter = { userId };
        if (type && MEMORY_TYPES.includes(String(type))) filter.type = String(type);
        if (category === "profile" || category === "chat") filter.category = category;

        const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 200);
        const memories = await MemoryChunk.find(filter)
            .sort({ category: -1, createdAt: -1 })
            .limit(safeLimit)
            .select("-embedding")
            .lean();

        const enriched = memories.map((m) => ({ ...m, bytes: byteLengthUtf8(m.text) }));
        return res.status(200).json({ success: true, count: enriched.length, data: enriched });
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/memory/stats — Exact UTF-8 byte usage & profile/chat breakdown.
 */
export const getMemoryStats = async (req, res, next) => {
    try {
        const chunks = await MemoryChunk.find({ userId: req.user.id })
            .select("text category key")
            .lean();
        return res.status(200).json({ success: true, ...computeMemoryStats(chunks) });
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/memory/personalize — Returns saved personalization answers keyed by question id.
 */
export const getPersonalization = async (req, res, next) => {
    try {
        const facts = await MemoryChunk.find({
            userId: req.user.id,
            category: "profile",
            key: /^profile:/,
        })
            .select("key text updatedAt")
            .lean();

        const answers = {};
        for (const fact of facts) {
            const rawKey = String(fact.key || "").replace(/^profile:/, "");
            // Prefer exact stored value in metadata? Extract cleanly or fallback to fact text
            const match = fact.text.match(/^[^:"]+(?::\s*|\s+"?)(.+?)"?\.?$/);
            answers[rawKey] = match ? match[1].replace(/^"|"$/g, "").replace(/\.$/, "") : fact.text;
        }
        return res.status(200).json({ success: true, answers, facts });
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/memory/personalize — Upserts 18 quiz answers as category:"profile" facts within 500 KB cap.
 */
export const savePersonalization = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const answers = req.body?.answers;
        if (!answers || typeof answers !== "object") {
            return res.status(400).json({ success: false, error: "Object field 'answers' is required." });
        }

        const pending = [];
        for (const [field, builder] of Object.entries(PERSONALIZE_FACT_BUILDERS)) {
            const val = String(answers[field] ?? "").trim();
            if (!val) continue;
            pending.push({ key: `profile:${field}`, text: builder(val) });
        }

        const existing = await MemoryChunk.find({ userId }).select("text key category").lean();
        const replacingKeys = new Set(pending.map((p) => p.key));
        const keptBytes = existing
            .filter((c) => !replacingKeys.has(c.key))
            .reduce((sum, c) => sum + byteLengthUtf8(c.text), 0);
        const newBytes = pending.reduce((sum, p) => sum + byteLengthUtf8(p.text), 0);

        if (keptBytes + newBytes > MEMORY_LIMIT_BYTES) {
            return res.status(413).json({
                success: false,
                error: "Memory limit (500 KB) reached. Please delete old memories before saving.",
            });
        }

        const saved = [];
        for (const item of pending) {
            let embedding = [];
            try {
                embedding = await generateEmbedding(item.text);
            } catch {
                // Keep profile fact even if embedding API is temporarily throttled
            }
            const doc = await MemoryChunk.findOneAndUpdate(
                { userId, key: item.key },
                { userId, key: item.key, text: item.text, embedding, speaker: "owner", type: "preference", category: "profile" },
                { upsert: true, returnDocument: "after" }
            ).select("-embedding");
            saved.push(doc);
        }

        const allChunks = await MemoryChunk.find({ userId }).select("text category key").lean();
        return res.status(200).json({
            success: true,
            savedCount: saved.length,
            stats: computeMemoryStats(allChunks),
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/memory — Creates a new MemoryChunk enforcing the 500 KB per-user limit.
 */
export const createMemory = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { text, speaker = "owner", type = "note", sessionId = null } = req.body || {};
        const cleanedText = String(text || "").trim();
        if (!cleanedText) return res.status(400).json({ success: false, error: "Field 'text' is required." });
        if (!MEMORY_SPEAKERS.includes(speaker)) return res.status(400).json({ success: false, error: "Invalid speaker." });
        if (!MEMORY_TYPES.includes(type)) return res.status(400).json({ success: false, error: "Invalid type." });

        const existing = await MemoryChunk.find({ userId }).select("text").lean();
        const usedBytes = existing.reduce((sum, c) => sum + byteLengthUtf8(c.text), 0);
        if (usedBytes + byteLengthUtf8(cleanedText) > MEMORY_LIMIT_BYTES) {
            return res.status(413).json({
                success: false,
                error: "Memory limit (500 KB) reached. Please delete old memories to save new ones.",
            });
        }

        const embedding = await generateEmbedding(cleanedText);
        const created = await MemoryChunk.create({
            userId, text: cleanedText, embedding, speaker, type, category: "chat",
            sessionId: sessionId ? String(sessionId).trim() : null,
        });
        const payload = created.toObject();
        delete payload.embedding;
        payload.bytes = byteLengthUtf8(cleanedText);
        return res.status(201).json({ success: true, data: payload });
    } catch (error) {
        return next(error);
    }
};

/**
 * DELETE /api/memory/chat — Clears all learned chat (non-profile) memories for the user.
 */
export const clearChatMemories = async (req, res, next) => {
    try {
        const result = await MemoryChunk.deleteMany({
            userId: req.user.id,
            category: { $ne: "profile" },
        });
        const remaining = await MemoryChunk.find({ userId: req.user.id }).select("text category key").lean();
        return res.status(200).json({
            success: true,
            deletedCount: result.deletedCount,
            stats: computeMemoryStats(remaining),
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * DELETE /api/memory/ambient — Clears only passive ambient_context chunks (preserves profile & chat).
 */
export const clearAmbientMemories = async (req, res, next) => {
    try {
        const result = await MemoryChunk.deleteMany({
            userId: req.user.id,
            sessionId: "ambient_context",
            category: { $ne: "profile" },
        });
        const remaining = await MemoryChunk.find({ userId: req.user.id }).select("text category key").lean();
        return res.status(200).json({
            success: true,
            deletedCount: result.deletedCount,
            stats: computeMemoryStats(remaining),
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * DELETE /api/memory/:id — Deletes a single memory chunk owned by the current user.
 */
export const deleteMemory = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, error: "Invalid memory ID format." });
        }
        const deleted = await MemoryChunk.findOneAndDelete({ _id: id, userId: req.user.id });
        if (!deleted) return res.status(404).json({ success: false, error: "Memory chunk not found." });
        return res.status(200).json({ success: true, deletedId: id });
    } catch (error) {
        return next(error);
    }
};
