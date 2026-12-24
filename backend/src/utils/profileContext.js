const computeAge = (dob) => {
    if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
    const birth = new Date(`${dob}T00:00:00Z`);
    if (Number.isNaN(birth.getTime())) return null;

    const now = new Date();
    let age = now.getUTCFullYear() - birth.getUTCFullYear();
    const monthDiff = now.getUTCMonth() - birth.getUTCMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < birth.getUTCDate())) {
        age -= 1;
    }
    return age >= 0 && age < 130 ? age : null;
};

/**
 * Formats non-empty user profile fields into a compact AI system prompt context block.
 */
export const buildUserProfileContext = (user) => {
    if (!user || typeof user !== "object") return "";

    const parts = [];
    if (user.name) parts.push(`Name: ${user.name}`);
    const age = computeAge(user.dob);
    if (age !== null) parts.push(`Age: ${age}`);
    if (user.gender) parts.push(`Gender: ${user.gender}`);
    if (user.phone) parts.push(`Phone: ${user.phone}`);

    const addr = user.address || {};
    const location = [addr.line, addr.city || user.city, addr.state, addr.country, addr.pincode]
        .map((s) => String(s || "").trim())
        .filter(Boolean)
        .join(", ");
    if (location) parts.push(`Address: ${location}`);

    if (user.occupation) parts.push(`Occupation: ${user.occupation}`);
    if (user.bio) parts.push(`Bio: ${user.bio}`);

    if (parts.length === 0) return "";
    return `User Profile: ${parts.join(" | ")}`;
};
