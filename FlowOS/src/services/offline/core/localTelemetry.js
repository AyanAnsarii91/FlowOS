/**
 * Throttled monotonic telemetry store for LiteRT-LM on-device inference.
 * Caps UI subscriber notifications at ~8 Hz (125ms) so streaming never causes frame drops.
 */
const MAX_HISTORY = 10;
const NOTIFY_THROTTLE_MS = 125;

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

let state = {
  generating: false,
  modelName: "",
  modelFormat: "litertlm",
  backend: "cpu",
  loadState: "unloaded", // "unloaded" | "loading" | "ready" | "error"
  loadTimeMs: 0,
  modelSizeMb: 0,
  liveTokPerSec: 0,
  liveOutputTokens: 0,
  liveTtftMs: 0,
  lastTurn: null,
  avgTokPerSec: 0,
  peakTokPerSec: 0,
  contextUsed: 0,
  contextMax: 2048,
  freeRamMb: null,
  isLowMemory: false,
  cloudCallsBlocked: 0,
  history: [],
};

let lastNotifyAt = 0;
let pendingTimer = null;
const listeners = new Set();

const emit = (force = false) => {
  if (!listeners.size) return;
  const elapsed = Date.now() - lastNotifyAt;
  if (force || elapsed >= NOTIFY_THROTTLE_MS) {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    lastNotifyAt = Date.now();
    const snap = getTelemetrySnapshot();
    listeners.forEach((cb) => {
      try { cb(snap); } catch { /* safe ignore */ }
    });
    return;
  }
  if (!pendingTimer) {
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      emit(true);
    }, Math.max(16, NOTIFY_THROTTLE_MS - elapsed));
  }
};

export const getTelemetrySnapshot = () => ({
  ...state,
  history: state.history.slice(0, MAX_HISTORY),
});

export const subscribeTelemetry = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const recordModelStatus = (patch = {}) => {
  state = { ...state, ...patch };
  emit(true);
};

export const recordBlockedCloudCall = (label = "") => {
  state = { ...state, cloudCallsBlocked: state.cloudCallsBlocked + 1 };
  console.log(`[offline:ai_gate] blocked ai_endpoint=${label} reason=local_companion_only gemini_calls=0 total_blocked=${state.cloudCallsBlocked}`);
  emit(false);
};

export const startGenerationTrace = () => {
  const start = nowMs();
  let firstTokenAt = 0;
  let tokens = 0;
  let smoothTps = 0;
  state = { ...state, generating: true, liveTokPerSec: 0, liveOutputTokens: 0, liveTtftMs: 0 };
  emit(true);

  return {
    onToken(chunkText = "") {
      if (!chunkText) return;
      const t = nowMs();
      if (!firstTokenAt) firstTokenAt = t;
      tokens += Math.max(1, Math.round(String(chunkText).length / 4));
      const decodeSec = (t - firstTokenAt) / 1000;
      if (decodeSec >= 0.35 && tokens >= 3) {
        const instTps = tokens / decodeSec;
        smoothTps = smoothTps > 0 ? smoothTps * 0.72 + instTps * 0.28 : instTps;
      }
      state = {
        ...state,
        liveTtftMs: Math.round(firstTokenAt - start),
        liveOutputTokens: tokens,
        liveTokPerSec: Number(smoothTps.toFixed(1)),
      };
      emit(false);
    },
    finish({
      stats = null,
      memory = null,
      contextUsed = null,
      contextMax = null,
      stopReason = "eos",
      sttMs = 0,
      intentMs = 0,
      ttsStartMs = 0,
      mode = "offline_only",
    } = {}) {
      const totalMs = Math.round(nowMs() - start);
      const ttftMs = Math.round(stats?.timeToFirstToken || (firstTokenAt ? firstTokenAt - start : 0));
      const inputTokens = Number(stats?.promptTokens) || 0;
      const outputTokens = Number(stats?.completionTokens) || tokens;
      const tps = Number(
        stats?.tokensPerSecond > 0
          ? stats.tokensPerSecond
          : outputTokens > 0 && totalMs > ttftMs
            ? outputTokens / Math.max(0.05, (totalMs - ttftMs) / 1000)
            : 0
      );
      const roundedTps = Number(tps.toFixed(1));
      const turn = {
        ts: Date.now(),
        mode,
        inputTokens,
        outputTokens,
        ttftMs,
        tokPerSec: roundedTps,
        totalMs,
        sttMs: Math.round(sttMs),
        intentMs: Math.round(intentMs),
        llmTotalMs: Math.round(stats?.totalTime || totalMs),
        ttsStartMs: Math.round(ttsStartMs),
        stopReason,
        cloudCalls: 0,
      };
      const history = [turn, ...state.history].slice(0, MAX_HISTORY);
      const validTps = history.map((h) => h.tokPerSec).filter((n) => n > 0);
      const avgTokPerSec = validTps.length
        ? Number((validTps.reduce((a, b) => a + b, 0) / validTps.length).toFixed(1))
        : 0;
      const peakTokPerSec = Math.max(state.peakTokPerSec || 0, roundedTps);

      state = {
        ...state,
        generating: false,
        liveTokPerSec: roundedTps,
        liveOutputTokens: outputTokens,
        liveTtftMs: ttftMs,
        lastTurn: turn,
        avgTokPerSec,
        peakTokPerSec,
        contextUsed: typeof contextUsed === "number" && contextUsed >= 0 ? contextUsed : state.contextUsed,
        contextMax: typeof contextMax === "number" && contextMax > 0 ? contextMax : state.contextMax,
        freeRamMb: memory?.availableMemoryBytes ? Math.round(memory.availableMemoryBytes / 1048576) : state.freeRamMb,
        isLowMemory: Boolean(memory?.isLowMemory),
        history,
      };
      console.log(
        `[local:telemetry] stt_ms=${turn.sttMs} intent_ms=${turn.intentMs} llm_ttft_ms=${turn.ttftMs} llm_total_ms=${turn.llmTotalMs} tts_start_ms=${turn.ttsStartMs} tok_s=${turn.tokPerSec} out_tok=${turn.outputTokens} stop=${turn.stopReason} total_ms=${turn.totalMs} cloud_calls=0`
      );
      emit(true);
      return turn;
    },
  };
};

export const resetTelemetryHistory = () => {
  state = { ...state, history: [], avgTokPerSec: 0, peakTokPerSec: 0, lastTurn: null };
  emit(true);
};
