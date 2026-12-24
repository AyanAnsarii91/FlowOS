import jwt from "jsonwebtoken";

let warnedMissingSecret = false;

export const getJwtSecret = () => {
    const secret = process.env.JWT_SECRET;
    if (secret && secret.trim()) return secret;

    if (!warnedMissingSecret) {
        warnedMissingSecret = true;
        console.warn(
            "[authMiddleware] WARNING: JWT_SECRET is not set. Using insecure dev fallback secret."
        );
    }
    return "flowos-dev-fallback-secret-change-in-prod";
};

/**
 * Verifies Authorization: Bearer <token> and attaches req.user = { id, email }.
 */
export const requireAuth = (req, res, next) => {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            error: "Authentication required. Missing Bearer token.",
        });
    }

    const token = header.slice(7).trim();
    if (!token) {
        return res.status(401).json({
            success: false,
            error: "Authentication required. Empty token.",
        });
    }

    try {
        const decoded = jwt.verify(token, getJwtSecret());
        req.user = {
            id: String(decoded.sub || decoded.id),
            email: decoded.email || "",
        };
        return next();
    } catch (err) {
        return res.status(401).json({
            success: false,
            error: err?.name === "TokenExpiredError" ? "Session expired. Please log in again." : "Invalid authentication token.",
        });
    }
};

/**
 * Optional auth middleware: attaches real req.user if a valid Bearer token is present,
 * otherwise leaves req.user unset so devUser fallback can handle unauthenticated local testing.
 */
export const optionalAuth = (req, _res, next) => {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) return next();
    const token = header.slice(7).trim();
    if (!token) return next();

    try {
        const decoded = jwt.verify(token, getJwtSecret());
        req.user = {
            id: String(decoded.sub || decoded.id),
            email: decoded.email || "",
        };
    } catch {
        // Leave unset for safe dev fallback
    }
    return next();
};
