import axios from "axios";

/**
 * Configure via EXPO_PUBLIC_API_URL in your Expo .env file.
 * For Android emulator use http://10.0.2.2:5000; for a physical device use your PC's LAN IP.
 */
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || "http://localhost:5000";

const client = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

let currentAuthToken = null;

export const setAuthToken = (token) => {
  currentAuthToken = token || null;
};

client.interceptors.request.use((config) => {
  if (currentAuthToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${currentAuthToken}`;
  }
  return config;
});

const extractErrorMessage = (error) =>
  error?.response?.data?.error ||
  error?.message ||
  "Network request failed. Please try again.";

// --- Auth & Profile API ---
export const authSignup = async ({ name, email, password }) => {
  try {
    const { data } = await client.post("/api/auth/signup", { name, email, password });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const authLogin = async ({ email, password }) => {
  try {
    const { data } = await client.post("/api/auth/login", { email, password });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const authMe = async () => {
  try {
    const { data } = await client.get("/api/auth/me");
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const updateProfileApi = async (payload) => {
  try {
    const { data } = await client.patch("/api/profile", payload);
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const uploadAvatarApi = async (imageUri) => {
  try {
    const formData = new FormData();
    formData.append("avatar", {
      uri: imageUri,
      name: "avatar.jpg",
      type: "image/jpeg",
    });
    const { data } = await client.post("/api/profile/avatar", formData, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 20000,
    });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

// --- Memory & RAG API ---
export const fetchMemories = async ({ type, limit = 50 } = {}) => {
  try {
    const params = {};
    if (type && type !== "all") params.type = type;
    if (limit) params.limit = limit;
    const { data } = await client.get("/api/memory", { params });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const saveMemory = async ({ text, speaker = "owner", type = "note", sessionId = null }) => {
  try {
    const { data } = await client.post("/api/memory", { text, speaker, type, sessionId });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const deleteMemory = async (memoryId) => {
  try {
    const { data } = await client.delete(`/api/memory/${memoryId}`);
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const askAssistant = async ({ text, calendarContext = "", speaker = "owner" }) => {
  try {
    const { data } = await client.post("/api/assistant", { text, calendarContext, speaker });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const askAssistantAudio = async (audioUri, speaker = "owner", isAwake = true) => {
  try {
    const formData = new FormData();
    const ext = String(audioUri || "").split(".").pop()?.toLowerCase() || "m4a";
    const mimeType = ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : "audio/m4a";
    formData.append("audio", { uri: audioUri, name: `voice-chunk.${ext}`, type: mimeType });
    formData.append("speaker", speaker);
    formData.append("isAwake", String(Boolean(isAwake)));
    const { data } = await client.post("/api/assistant/audio", formData, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 30000,
    });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const requestProactiveCheckIn = async ({ recentReplies = [] } = {}) => {
  try {
    const { data } = await client.post("/api/assistant/proactive", { recentReplies });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const fetchMemoryStats = async () => {
  try {
    const { data } = await client.get("/api/memory/stats");
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const fetchPersonalization = async () => {
  try {
    const { data } = await client.get("/api/memory/personalize");
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const savePersonalization = async (answers) => {
  try {
    const { data } = await client.post("/api/memory/personalize", { answers });
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export const clearChatMemories = async () => {
  try {
    const { data } = await client.delete("/api/memory/chat");
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

export default client;
