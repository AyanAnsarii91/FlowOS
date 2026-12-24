import MemoryChunk from "../models/MemoryChunk.js";

const VECTOR_INDEX_NAME = "vector_index";
const DEFAULT_LIMIT = 5;
const FALLBACK_SCAN_LIMIT = 200;

const cosineSimilarity = (vecA, vecB) => {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
        return 0;
    }

    let dot = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < vecA.length; i += 1) {
        dot += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }

    const denominator = Math.sqrt(normA) * Math.sqrt(normB);
    return denominator === 0 ? 0 : dot / denominator;
};

const fallbackCosineSearch = async ({ userId, queryEmbedding, limit }) => {
    const candidates = await MemoryChunk.find({
        userId,
        embedding: { $exists: true, $ne: [] },
    })
        .sort({ createdAt: -1 })
        .limit(FALLBACK_SCAN_LIMIT)
        .select("text speaker type sessionId embedding createdAt")
        .lean();

    const ranked = candidates
        .map((chunk) => ({
            _id: chunk._id,
            text: chunk.text,
            speaker: chunk.speaker,
            type: chunk.type,
            sessionId: chunk.sessionId,
            createdAt: chunk.createdAt,
            score: cosineSimilarity(queryEmbedding, chunk.embedding),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

    console.log(
        `[ragService] searchMode=cosine_fallback | userId=${userId} | scanned=${candidates.length} | returned=${ranked.length}`
    );

    return ranked;
};

/**
 * Retrieves top matching MemoryChunk documents using MongoDB Atlas $vectorSearch.
 * Falls back cleanly to in-memory cosine similarity if the Atlas index is unavailable or empty.
 */
export const searchRelevantMemories = async ({
    userId,
    queryEmbedding,
    limit = DEFAULT_LIMIT,
}) => {
    if (!userId || !Array.isArray(queryEmbedding) || queryEmbedding.length === 0) {
        return { memories: [], searchMode: "skipped" };
    }

    const numCandidates = Math.max(limit * 10, 50);

    try {
        const results = await MemoryChunk.aggregate([
            {
                $vectorSearch: {
                    index: VECTOR_INDEX_NAME,
                    path: "embedding",
                    queryVector: queryEmbedding,
                    numCandidates,
                    limit,
                    filter: { userId },
                },
            },
            {
                $project: {
                    text: 1,
                    speaker: 1,
                    type: 1,
                    sessionId: 1,
                    createdAt: 1,
                    score: { $meta: "vectorSearchScore" },
                },
            },
        ]);

        console.log(
            `[ragService] searchMode=atlas_vector_search | userId=${userId} | rawCandidates=${results.length}`
        );

        if (results.length > 0) {
            return {
                memories: results,
                searchMode: "atlas_vector_search",
            };
        }

        console.warn(
            `[ragService] $vectorSearch returned 0 results for userId=${userId}. Trying cosine fallback.`
        );
        const fallbackResults = await fallbackCosineSearch({
            userId,
            queryEmbedding,
            limit,
        });

        return {
            memories: fallbackResults,
            searchMode: "cosine_fallback_empty_index",
        };
    } catch (error) {
        console.warn(
            `[ragService] Atlas $vectorSearch unavailable (${error.message}). Using cosine fallback.`
        );

        const fallbackResults = await fallbackCosineSearch({
            userId,
            queryEmbedding,
            limit,
        });

        return {
            memories: fallbackResults,
            searchMode: "cosine_fallback",
        };
    }
};
