import { Router } from "express";
import multer from "multer";

import {
    askAssistant,
    askAssistantAudio,
    handleProactiveCheckIn,
} from "../controllers/assistantController.js";

const router = Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
});

router.post("/", askAssistant);
router.post("/audio", upload.single("audio"), askAssistantAudio);
router.post("/proactive", handleProactiveCheckIn);

export default router;
