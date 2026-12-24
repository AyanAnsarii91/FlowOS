import { rateLimit } from "express-rate-limit";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 100;

/**
 * Rate limiter middleware applied to /api routes to protect backend & AI quotas.
 */
export const apiRateLimiter = rateLimit({
    windowMs: WINDOW_MS,
    max: MAX_REQUESTS_PER_WINDOW,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        success: false,
        error: "Too many requests. Please slow down and try again shortly.",
    },
});
