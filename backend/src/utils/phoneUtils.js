/**
 * Normalizes a phone number string:
 * - Strips spaces, dashes, and parentheses.
 * - Preserves existing international country codes (+1, +44, +91, etc.).
 * - Automatically prepends "+91" to bare 10-digit numbers.
 */
export const normalizePhoneNumber = (raw) => {
    const input = String(raw || "").trim();
    if (!input) return { phone: "", countryCode: "" };

    const stripped = input.replace(/[\s\-().]/g, "");

    if (stripped.startsWith("+")) {
        const digits = stripped.slice(1).replace(/\D/g, "");
        if (!digits) return { phone: "", countryCode: "" };
        const codeMatch = `+${digits}`.match(/^\+(\d{1,3})/);
        return {
            phone: `+${digits}`,
            countryCode: codeMatch ? `+${codeMatch[1]}` : "",
        };
    }

    const digitsOnly = stripped.replace(/\D/g, "");
    if (digitsOnly.length === 10) {
        return { phone: `+91${digitsOnly}`, countryCode: "+91" };
    }
    if (digitsOnly.length > 10 && digitsOnly.startsWith("91") && digitsOnly.length === 12) {
        return { phone: `+${digitsOnly}`, countryCode: "+91" };
    }
    return { phone: digitsOnly ? `+${digitsOnly}` : "", countryCode: "" };
};
