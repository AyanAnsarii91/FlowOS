export const MEMORY_LIMIT_BYTES = 10 * 1024 * 1024; // 10 MB per-user RAG cap (separate docs, safe vs 16 MB doc limit)

export const PERSONALIZE_FACT_BUILDERS = {
    nickname: (v) => `Call the user "${v}".`,
    age_birthday: (v) => `User age or birthday: ${v}.`,
    city: (v) => `User lives in ${v}.`,
    role: (v) => `User's current role is ${v}.`,
    language: (v) => `User's preferred reply language is ${v}.`,
    tone: (v) => `Preferred companion tone: ${v}.`,
    reply_length: (v) => `Preferred reply length: ${v}.`,
    humor: (v) => `Preferred humor level: ${v}.`,
    routine: (v) => `User's daily routine is ${v}.`,
    favorite_food: (v) => `User's favorite food is ${v}.`,
    favorite_color: (v) => `User's favorite color is ${v}.`,
    favorite_music: (v) => `User's favorite music/artist: ${v}.`,
    favorite_movies: (v) => `User's favorite movies/shows: ${v}.`,
    hobbies: (v) => `User's top hobbies: ${v}.`,
    goal: (v) => `User's main current goal/project: ${v}.`,
    focus_hours: (v) => `User's focus hours: ${v}.`,
    top_apps: (v) => `User's most-used apps: ${v}.`,
    never_do: (v) => `Important rule — FlowOS must NEVER: ${v}.`,
};

export const byteLengthUtf8 = (text) => Buffer.byteLength(String(text || ""), "utf8");

export const computeMemoryStats = (chunks = []) => {
    let profileBytes = 0;
    let profileCount = 0;
    let chatBytes = 0;
    let chatCount = 0;

    for (const chunk of chunks) {
        const bytes = byteLengthUtf8(chunk.text);
        if (chunk.category === "profile" || (chunk.key && chunk.key.startsWith("profile:"))) {
            profileBytes += bytes;
            profileCount += 1;
        } else {
            chatBytes += bytes;
            chatCount += 1;
        }
    }

    return {
        usedBytes: profileBytes + chatBytes,
        limitBytes: MEMORY_LIMIT_BYTES,
        count: profileCount + chatCount,
        breakdown: {
            profileBytes,
            profileCount,
            chatBytes,
            chatCount,
        },
    };
};
