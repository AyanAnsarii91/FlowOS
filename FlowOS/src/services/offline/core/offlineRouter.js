import { executeDeviceAction } from "../../actions/actionExecutor";
import { matchOfflineIntent } from "../../../utils/localIntentRouter";
import { getEngineModeSync, getLocalConfigSync, isAiCloudEndpoint, isOfflineOnlySync } from "./offlineModeStore";
import { cancelLocalGeneration, generateStreamingReply } from "../llm/litertManager";
import { speakLocalOffline, stopLocalSpeech } from "../voice/localTtsService";
import { recordBlockedCloudCall } from "./localTelemetry";

/**
 * Companion AI gate used for voice/vision/narrate endpoints only.
 * NEVER blocks /api/auth/*, /health, /api/profile/*, /api/memory/*, or model downloads.
 */
export const isCompanionAiBlocked = (endpoint = "") => {
  if (!isOfflineOnlySync() || !isAiCloudEndpoint(endpoint)) return false;
  recordBlockedCloudCall(endpoint);
  return true;
};

export { isAiCloudEndpoint };

export const stopAllOfflineOutput = async (isBargeIn = true) => {
  cancelLocalGeneration();
  await stopLocalSpeech(isBargeIn);
};

/**
 * Full zero-Gemini local turn orchestrator:
 * Input -> localIntentRouter (< 50ms) -> actionExecutor OR LiteRT-LM streaming -> localTtsService (expo-speech + VRM lip-sync).
 */
export const runOfflineTurn = async (inputText, { sttMs = 0, onToken, speak = true } = {}) => {
  const text = String(inputText || "").trim();
  if (!text) return { ok: false, reason: "empty_input", cloudCalls: 0 };
  const turnStart = Date.now();
  const mode = getEngineModeSync();

  const intentStart = Date.now();
  const hit = matchOfflineIntent(text);
  const intentMs = Date.now() - intentStart;

  if (hit) {
    if (hit.action?.type === "STOP_SPEECH") {
      await stopAllOfflineOutput(true);
      return { ok: true, reply: "", source: "local_intent", intentMs, totalMs: Date.now() - turnStart, cloudCalls: 0 };
    }
    if (hit.action) {
      await executeDeviceAction(hit.action);
    }
    if (speak && hit.reply) {
      await speakLocalOffline(hit.reply, { emotion: hit.emotion || "focused" });
    }
    console.log(
      `[local:telemetry] stt_ms=${sttMs} intent_ms=${intentMs} llm_ttft_ms=0 llm_total_ms=0 total_ms=${Date.now() - turnStart} source=local_intent cloud_calls=0`
    );
    return {
      ok: true,
      reply: hit.reply,
      action: hit.action,
      source: hit.cloudOnly ? "offline_notice" : "local_intent",
      intentMs,
      totalMs: Date.now() - turnStart,
      cloudCalls: 0,
    };
  }

  // Conversational / complex turn -> LiteRT-LM on device
  const res = await generateStreamingReply(text, { onToken, sttMs, intentMs, mode });
  if (res.action) {
    await executeDeviceAction(res.action);
  }
  const cfg = getLocalConfigSync();
  const shouldSpeak = speak && res.reply && cfg.tts?.speakMode !== "cloud_only";
  if (shouldSpeak) {
    await speakLocalOffline(res.reply, { emotion: res.emotion || "neutral" });
  }
  return {
    ok: true,
    reply: res.reply,
    action: res.action,
    telemetry: res.telemetry,
    source: "litert_lm",
    stopReason: res.stopReason,
    totalMs: Date.now() - turnStart,
    cloudCalls: 0,
  };
};
