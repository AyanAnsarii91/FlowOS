/**
 * Owner/Developer role helper strictly driven by DEV_ADMIN_EMAILS env var.
 * NEVER hardcode, log, or return the DEV_ADMIN_EMAILS list anywhere.
 */

const stripQuotes = (s = "") => String(s || "").trim().replace(/^["']+|["']+$/g, "").trim();

const parseDevAdminEmails = () => {
    const raw = stripQuotes(process.env.DEV_ADMIN_EMAILS || "");
    if (!raw) return [];
    return raw
        .split(",")
        .map((e) => stripQuotes(e).toLowerCase())
        .filter(Boolean);
};

/** Returns true ONLY when normalized email matches an entry in DEV_ADMIN_EMAILS. */
export const isDeveloperEmail = (email) => {
    const normalized = String(email || "").trim().toLowerCase();
    if (!normalized) return false;
    const allowList = parseDevAdminEmails();
    if (allowList.length === 0) return false;
    return allowList.includes(normalized);
};

/** Express middleware allowing only authenticated users with DEV_ADMIN_EMAILS access. */
export const requireDeveloper = (req, res, next) => {
    if (!req.user || !isDeveloperEmail(req.user.email)) {
        return res.status(403).json({
            success: false,
            error: "Forbidden: developer access required.",
        });
    }
    return next();
};
