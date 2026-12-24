import { GoogleGenerativeAI } from "@google/generative-ai";

const DEFAULT_EMBEDDING_MODEL = "text-embedding-004";

const createClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        const error = new Error("GEMINI_API_KEY is not configured on the server.");
        error.statusCode = 500;
        throw error;
    }
    return new GoogleGenerativeAI(apiKey);
};

/**
 * Generates a numeric vector embedding for the given text using Gemini embeddings.
 */
export const generateEmbedding = async (text) => {
    const cleaned = String(text || "").trim();
    if (!cleaned) {
        const error = new Error("Cannot generate embedding for empty text.");
        error.statusCode = 400;
        throw error;
    }

    const modelName = process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
    const genAI = createClient();
    const model = genAI.getGenerativeModel({ model: modelName });

    try {
        const result = await model.embedContent(cleaned);
        const values = result?.embedding?.values;

        if (!Array.isArray(values) || values.length === 0) {
            throw new Error("Embedding API returned an empty vector.");
        }

        return values;
    } catch (error) {
        console.error(`[embeddingService] Failed with model "${modelName}":`, error.message);
        const wrapped = new Error(`Embedding generation failed: ${error.message}`);
        wrapped.statusCode = 502;
        throw wrapped;
    }
};
