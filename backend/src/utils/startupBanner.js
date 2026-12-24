const ANSI = {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    cyan: "\x1b[36m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    magenta: "\x1b[35m",
    blue: "\x1b[34m",
    white: "\x1b[97m",
    bgBlue: "\x1b[44m",
    bgGreen: "\x1b[42m",
    bgYellow: "\x1b[43m",
    black: "\x1b[30m",
};

const formatIstTimestamp = () => {
    const formatted = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
    }).format(new Date());

    return `${formatted} IST`;
};

const getEnvBadge = (env) => {
    const normalized = String(env || "development").toLowerCase();

    if (normalized === "production") {
        return `${ANSI.bgGreen}${ANSI.black}${ANSI.bold} PROD ${ANSI.reset}`;
    }
    if (normalized === "staging") {
        return `${ANSI.bgYellow}${ANSI.black}${ANSI.bold} STAGING ${ANSI.reset}`;
    }
    return `${ANSI.bgBlue}${ANSI.white}${ANSI.bold} ${normalized.toUpperCase()} ${ANSI.reset}`;
};

const formatRow = (label, value, valueColor = ANSI.white) => {
    const paddedLabel = label.padEnd(13, " ");
    return `  ${ANSI.dim}${paddedLabel}${ANSI.reset}  ${valueColor}${value}${ANSI.reset}`;
};

/**
 * Prints a clean, aligned terminal startup banner with zero external dependencies.
 */
export const printStartupBanner = ({ port, env, dbHost, dbName }) => {
    const localUrl = `http://localhost:${port}`;
    const healthUrl = `${localUrl}/health`;
    const divider = `${ANSI.dim}${"─".repeat(54)}${ANSI.reset}`;
    const dbDisplay = dbName && dbHost ? `${dbName} @ ${dbHost}` : "Not connected";

    const lines = [
        "",
        divider,
        `  ${ANSI.cyan}${ANSI.bold}FlowOS API Server${ANSI.reset}  ${ANSI.green}● ONLINE${ANSI.reset}  ${getEnvBadge(env)}`,
        divider,
        formatRow("Local URL", localUrl, ANSI.cyan),
        formatRow("Health URL", healthUrl, ANSI.green),
        formatRow("MongoDB", dbDisplay, ANSI.magenta),
        formatRow("Node.js", process.version, ANSI.white),
        formatRow("Started At", formatIstTimestamp(), ANSI.yellow),
        divider,
        "",
    ];

    console.log(lines.join("\n"));
};
