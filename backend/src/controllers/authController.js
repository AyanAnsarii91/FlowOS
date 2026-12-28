import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import User from "../models/User.js";
import { getJwtSecret } from "../middleware/authMiddleware.js";
import { isDeveloperEmail } from "../utils/devRole.js";

const toAuthUserPayload = (user) => ({
    ...user.toPublicJSON(),
    isDeveloper: isDeveloperEmail(user.email),
});

const TOKEN_EXPIRY = "30d";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const signUserToken = (user) =>
    jwt.sign(
        { sub: String(user._id), email: user.email },
        getJwtSecret(),
        { expiresIn: TOKEN_EXPIRY }
    );

/**
 * POST /api/auth/signup
 */
export const signup = async (req, res, next) => {
    try {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");

        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                error: "Name, email, and password are required.",
            });
        }
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({
                success: false,
                error: "Please enter a valid email address.",
            });
        }
        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                error: "Password must be at least 6 characters long.",
            });
        }

        const existing = await User.findOne({ email }).lean();
        if (existing) {
            return res.status(409).json({
                success: false,
                error: "An account with this email already exists.",
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const user = await User.create({ name, email, passwordHash });
        const token = signUserToken(user);

        return res.status(201).json({
            success: true,
            token,
            user: toAuthUserPayload(user),
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/auth/login
 */
export const login = async (req, res, next) => {
    try {
        const email = String(req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                error: "Email and password are required.",
            });
        }

        const user = await User.findOne({ email }).select("+passwordHash");
        if (!user) {
            return res.status(401).json({
                success: false,
                error: "Invalid email or password.",
            });
        }

        const matches = await bcrypt.compare(password, user.passwordHash);
        if (!matches) {
            return res.status(401).json({
                success: false,
                error: "Invalid email or password.",
            });
        }

        const token = signUserToken(user);
        return res.status(200).json({
            success: true,
            token,
            user: toAuthUserPayload(user),
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/auth/me (protected)
 */
export const getMe = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({
                success: false,
                error: "User account not found.",
            });
        }

        return res.status(200).json({
            success: true,
            user: toAuthUserPayload(user),
        });
    } catch (error) {
        return next(error);
    }
};
