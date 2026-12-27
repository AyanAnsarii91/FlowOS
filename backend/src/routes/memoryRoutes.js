import { Router } from "express";

import {
    clearAmbientMemories,
    clearChatMemories,
    createMemory,
    deleteMemory,
    getMemories,
    getMemoryStats,
    getPersonalization,
    savePersonalization,
} from "../controllers/memoryController.js";

const router = Router();

router.get("/stats", getMemoryStats);
router.get("/personalize", getPersonalization);
router.post("/personalize", savePersonalization);
router.delete("/ambient", clearAmbientMemories);
router.delete("/chat", clearChatMemories);

router.get("/", getMemories);
router.post("/", createMemory);
router.delete("/:id", deleteMemory);

export default router;
