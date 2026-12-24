import mongoose from "mongoose";

export const MEMORY_SPEAKERS = Object.freeze(["owner", "friend", "system"]);
export const MEMORY_TYPES = Object.freeze([
    "plan",
    "preference",
    "habit",
    "note",
    "conversation",
]);

const memoryChunkSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: [true, "userId is required"],
            trim: true,
            index: true,
        },
        text: {
            type: String,
            required: [true, "text is required"],
            trim: true,
        },
        embedding: {
            type: [Number],
            default: [],
        },
        speaker: {
            type: String,
            enum: {
                values: MEMORY_SPEAKERS,
                message: "speaker must be one of: owner, friend, system",
            },
            default: "owner",
            required: true,
        },
        type: {
            type: String,
            enum: {
                values: MEMORY_TYPES,
                message: "type must be one of: plan, preference, habit, note, conversation",
            },
            default: "conversation",
            required: true,
            index: true,
        },
        sessionId: {
            type: String,
            trim: true,
            index: true,
            default: null,
        },
        category: {
            type: String,
            enum: ["profile", "chat"],
            default: "chat",
            index: true,
        },
        key: {
            type: String,
            trim: true,
            default: null,
            index: true,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

memoryChunkSchema.index({ userId: 1, sessionId: 1, createdAt: -1 });
memoryChunkSchema.index({ userId: 1, type: 1, createdAt: -1 });
memoryChunkSchema.index({ userId: 1, key: 1 });

export const MemoryChunk = mongoose.model("MemoryChunk", memoryChunkSchema);
export default MemoryChunk;
