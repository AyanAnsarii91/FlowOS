import axios from "axios";
import {
  API_BASE_URL,
  ENV_MODE,
  HEALTH_URL,
  LIVE_VOICE_WS_URL,
  WS_BASE_URL,
  buildWsUrl,
} from "../../config/apiConfig";
import { createStepTimer } from "../../utils/stepTimer";
import { isAiCloudEndpoint, isOfflineOnlySync } from "../offline/core/offlineModeStore";
import { recordBlockedCloudCall } from "../offline/core/localTelemetry";

export { API_BASE_URL, WS_BASE_URL, LIVE_VOICE_WS_URL, HEALTH_URL };

export const getWebSocketUrl = (path = "/ws/live-voice") => buildWsUrl(path);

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
  const reqUrl = String(config?.url || "");
  if (isOfflineOnlySync() && isAiCloudEndpoint(reqUrl)) {
    recordBlockedCloudCall(reqUrl);
    const err = new Error("Local AI Companion mode active — cloud AI call blocked (login & app features stay active).");
    err.code = "OFFLINE_ONLY_BLOCKED";
    return Promise.reject(err);
  }
  if (currentAuthToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${currentAuthToken}`;
  }
  return config;
});

const extractErrorMessage = (error) => {
  if (error?.response?.data?.error) return error.response.data.error;
  if (error?.code === "OFFLINE_ONLY_BLOCKED") return error.message;
  if (error?.code === "ECONNABORTED" || /timeout/i.test(error?.message || "")) {
    return ENV_MODE === "development"
      ? `Local backend timeout (${API_BASE_URL}). Check that your PC server is running on port 5000.`
      : "FlowOS server is waking up — please try again in a few seconds.";
  }
  if (/network error/i.test(error?.message || "") || error?.code === "ERR_NETWORK") {
    return `Cannot reach ${API_BASE_URL}. Check Wi-Fi, firewall, or restart Expo with -c after changing .env.`;
  }
  return error?.message || "Network request failed. Please try again.";
};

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

export const clearAmbientMemoriesApi = async () => {
  try {
    const { data } = await client.delete("/api/memory/ambient");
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

export const requestProactiveCheckIn = async ({ recentReplies = [], calendarContext = "" } = {}) => {
  try {
    const payload = { recentReplies };
    if (calendarContext) payload.calendarContext = calendarContext;
    const { data } = await client.post("/api/assistant/proactive", payload);
    return data;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

let memoryStatsCache = { data: null, ts: 0 };
let memoryStatsInFlight = null;
const MEMORY_STATS_TTL_MS = 8000;

export const fetchMemoryStats = async () => {
  const now = Date.now();
  if (memoryStatsCache.data && now - memoryStatsCache.ts < MEMORY_STATS_TTL_MS) {
    return memoryStatsCache.data;
  }
  if (memoryStatsInFlight) return memoryStatsInFlight;
  memoryStatsInFlight = (async () => {
    try {
      const { data } = await client.get("/api/memory/stats");
      memoryStatsCache = { data, ts: Date.now() };
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error));
    } finally {
      memoryStatsInFlight = null;
    }
  })();
  return memoryStatsInFlight;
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

export const narrateActionOutcome = async ({ code, ok, context = {}, userTranscript = "", skipTts = false }) => {
  const timer = createStepTimer("narrate-client");
  try {
    const resp = await client.post(
      "/api/assistant/narrate",
      { code, ok, context, userTranscript, ...(skipTts ? { skipTts: true } : {}) },
      { timeout: 10000 }
    );
    const httpFetchMs = timer.mark().dt;
    const data = resp?.data || {};
    const message = data?.message || data?.text || "";
    const jsonParseMs = timer.mark().dt;
    const resBytes = data?.audioBase64 ? Math.round((data.audioBase64.length * 3) / 4) : 0;
    console.log(
      `[narrate:client] code=${code} http_fetch_ms=${httpFetchMs} json_parse_ms=${jsonParseMs} res_bytes=${resBytes} ${timer.mark().fmt}`
    );
    return {
      ok: Boolean(data?.ok),
      message,
      text: message,
      audioBase64: data?.audioBase64 || null,
      mimeType: data?.mimeType || (data?.audioBase64 ? "audio/mpeg" : null),
      lipSync: data?.lipSync || null,
      httpFetchMs,
      jsonParseMs,
      resBytes,
    };
  } catch (err) {
    console.warn(`[narrate:client] fail code=${code} err=${err?.message} ${timer.mark().fmt}`);
    return { ok: false, message: "", text: "", audioBase64: null, mimeType: null, reason: "network_error" };
  }
};

export default client;
