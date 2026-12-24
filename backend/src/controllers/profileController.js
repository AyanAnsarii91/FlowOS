import User, { ALLOWED_GENDERS } from "../models/User.js";
import MemoryChunk from "../models/MemoryChunk.js";
import { normalizePhoneNumber } from "../utils/phoneUtils.js";
import { buildUserProfileContext } from "../utils/profileContext.js";
import { generateEmbedding } from "../services/embeddingService.js";

const DOB_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PROFILE_SESSION_ID = "profile-context";

const syncProfileMemoryAsync = (user) => {
    const summary = buildUserProfileContext(user);
    if (!summary) return;
    const userId = String(user._id);

    generateEmbedding(summary)
        .then((embedding) =>
            MemoryChunk.findOneAndUpdate(
                { userId, sessionId: PROFILE_SESSION_ID },
                { userId, text: summary, embedding, speaker: "system", type: "preference", sessionId: PROFILE_SESSION_ID },
                { upsert: true, new: true }
            )
        )
        .then(() => console.log(`[profileController] Synced profile context to isolated RAG for userId=${userId}`))
        .catch((err) => console.warn(`[profileController] RAG profile sync warning: ${err.message}`));
};

/**
 * PATCH /api/profile (protected) — Normalizes phone, validates DOB/address, and syncs RAG profile context.
 */
export const updateProfile = async (req, res, next) => {
    try {
        const body = req.body || {};
        const updates = {};

        if (body.name !== undefined) {
            const name = String(body.name).trim();
            if (!name) return res.status(400).json({ success: false, error: "Name cannot be empty." });
            if (name.length > 80) return res.status(400).json({ success: false, error: "Name must be 80 characters or fewer." });
            updates.name = name;
        }

        if (body.phone !== undefined) {
            const { phone } = normalizePhoneNumber(body.phone);
            updates.phone = phone;
        }

        if (body.dob !== undefined) {
            const dob = String(body.dob).trim();
            if (dob && !DOB_REGEX.test(dob)) {
                return res.status(400).json({ success: false, error: "DOB must use YYYY-MM-DD format." });
            }
            updates.dob = dob;
        }

        if (body.gender !== undefined) {
            const gender = String(body.gender).trim();
            if (!ALLOWED_GENDERS.includes(gender)) {
                return res.status(400).json({ success: false, error: "Invalid gender value." });
            }
            updates.gender = gender;
        }

        if (body.address && typeof body.address === "object") {
            const addr = {
                line: String(body.address.line || "").trim().slice(0, 140),
                city: String(body.address.city || "").trim().slice(0, 80),
                state: String(body.address.state || "").trim().slice(0, 80),
                country: String(body.address.country || "").trim().slice(0, 80),
                pincode: String(body.address.pincode || "").trim().slice(0, 16),
            };
            updates.address = addr;
            updates.city = addr.city;
        } else if (body.city !== undefined) {
            updates.city = String(body.city).trim().slice(0, 80);
        }

        if (body.occupation !== undefined) updates.occupation = String(body.occupation).trim().slice(0, 80);

        if (body.bio !== undefined) {
            const bio = String(body.bio).trim();
            if (bio.length > 300) return res.status(400).json({ success: false, error: "Bio must be 300 characters or fewer." });
            updates.bio = bio;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, error: "No valid profile fields provided." });
        }

        const user = await User.findByIdAndUpdate(req.user.id, updates, { new: true, runValidators: true });
        if (!user) return res.status(404).json({ success: false, error: "User not found." });

        syncProfileMemoryAsync(user);
        return res.status(200).json({ success: true, user: user.toPublicJSON() });
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/profile/avatar (protected) — Stores compressed avatar image (≤ 120 KB) in MongoDB.
 */
export const uploadAvatar = async (req, res, next) => {
    try {
        if (!req.file?.buffer) {
            return res.status(400).json({ success: false, error: "Image file field 'avatar' is required." });
        }

        const user = await User.findByIdAndUpdate(
            req.user.id,
            { avatar: { data: req.file.buffer, contentType: req.file.mimetype } },
            { new: true }
        );
        if (!user) return res.status(404).json({ success: false, error: "User not found." });

        return res.status(200).json({ success: true, user: user.toPublicJSON() });
    } catch (error) {
        return next(error);
    }
};
