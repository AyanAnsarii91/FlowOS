import mongoose from "mongoose";

import MemoryChunk, { MEMORY_SPEAKERS, MEMORY_TYPES } from "../models/MemoryChunk.js";
import { generateEmbedding } from "../services/embeddingService.js";

/**
 * GET /api/memory
 * Lists saved memory chunks for the authenticated (or dev) user.
 */
export const getMemories = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { type, limit = "50" } = req.query;

        const filter = { userId };
        if (type && MEMORY_TYPES.includes(String(type))) {
            filter.type = String(type);
        }

        const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);

        const memories = await MemoryChunk.find(filter)
            .sort({ createdAt: -1 })
            .limit(safeLimit)
            .select("-embedding")
            .lean();

        res.status(200).json({
            success: true,
            count: memories.length,
            data: memories,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/memory
 * Generates an embedding for the text and stores a new MemoryChunk in MongoDB.
 */
export const createMemory = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { text, speaker = "owner", type = "note", sessionId = null } = req.body || {};

        const cleanedText = String(text || "").trim();
        if (!cleanedText) {
            return res.status(400).json({
                success: false,
                error: "Field 'text' is required and cannot be empty.",
            });
        }

        if (!MEMORY_SPEAKERS.includes(speaker)) {
            return res.status(400).json({
                success: false,
                error: `Invalid speaker. Expected one of: ${MEMORY_SPEAKERS.join(", ")}.`,
            });
        }

        if (!MEMORY_TYPES.includes(type)) {
            return res.status(400).json({
                success: false,
                error: `Invalid type. Expected one of: ${MEMORY_TYPES.join(", ")}.`,
            });
        }

        const embedding = await generateEmbedding(cleanedText);

        const created = await MemoryChunk.create({
            userId,
            text: cleanedText,
            embedding,
            speaker,
            type,
            sessionId: sessionId ? String(sessionId).trim() : null,
        });

        const payload = created.toObject();
        delete payload.embedding;

        return res.status(201).json({
            success: true,
            data: payload,
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * DELETE /api/memory/:id
 * Deletes a single memory chunk owned by the current user.
 */
export const deleteMemory = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                error: "Invalid memory ID format.",
            });
        }

        const deleted = await MemoryChunk.findOneAndDelete({ _id: id, userId });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                error: "Memory chunk not found.",
            });
        }

        return res.status(200).json({
            success: true,
            deletedId: id,
        });
    } catch (error) {
        return next(error);
    }
};
