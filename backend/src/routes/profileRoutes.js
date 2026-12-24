import { Router } from "express";
import multer from "multer";

import { updateProfile, uploadAvatar } from "../controllers/profileController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

const MAX_AVATAR_BYTES = 120 * 1024; // 120 KB strict cap
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_AVATAR_BYTES },
    fileFilter: (_req, file, cb) => {
        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
            const err = new Error("Only JPEG, PNG, or WebP images are allowed.");
            err.statusCode = 400;
            return cb(err);
        }
        return cb(null, true);
    },
});

const handleAvatarUpload = (req, res, next) => {
    upload.single("avatar")(req, res, (err) => {
        if (!err) return next();
        if (err.code === "LIMIT_FILE_SIZE") {
            return res.status(413).json({
                success: false,
                error: "Avatar image exceeds the 120 KB limit. Please compress and try again.",
            });
        }
        return res.status(err.statusCode || 400).json({
            success: false,
            error: err.message || "Invalid avatar upload.",
        });
    });
};

router.patch("/", requireAuth, updateProfile);
router.post("/avatar", requireAuth, handleAvatarUpload, uploadAvatar);

export default router;
