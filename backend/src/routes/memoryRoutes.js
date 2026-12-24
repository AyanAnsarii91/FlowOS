import { Router } from "express";

import {
    createMemory,
    deleteMemory,
    getMemories,
} from "../controllers/memoryController.js";

const router = Router();

router.get("/", getMemories);
router.post("/", createMemory);
router.delete("/:id", deleteMemory);

export default router;
