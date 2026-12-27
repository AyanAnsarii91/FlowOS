import * as Haptics from "expo-haptics";
import { useSessionStore } from "../../../store/useSessionStore";
import { useAuthStore } from "../../../store/useAuthStore";
import { emitHudUpdate } from "../../hudBridge";
import { executeDeviceAction } from "../../actions/actionExecutor";
import { matchOfflineIntent } from "../../../utils/localIntentRouter";
import { getFocusContextSnippet } from "../../focus/focusRagEngine";
import { getBatteryInfo } from "../../native/system/device/deviceUtilsService";
import { getLocalConfigSync, getRuntimeVoiceCaps, setRuntimeVoiceCaps } from "./offlineModeStore";
import { getActiveClaimsSync, getAmbientItemsSync, hydrateAmbientBuffer, retrieveAmbientContextSync } from "../../wake/ambientMemoryBuffer";
import { composeGroundedContext } from "../../proactive/groundingComposer";
import { verifyOfflineReply } from "../llm/outputVerifier";
import { getWakeSnapshot, hydrateWakeSettings, setWakeSessionState } from "../../wake/wakeSessionController";
import {
  cancelPendingPrewarm,
  handleOfflineLoopError,
  markOfflineSessionStarted,
  resetOfflineGreetingDedupe,
  runOfflineBootGreeting,
  runOfflineWakeCheck,
  scheduleOfflineGreetingPrewarm,
} from "../../wake/offlineWakeOrchestrator";
import { getInstalledModelPath } from "../sherpa/localVoiceModelManager";
import { cancelLocalGeneration, generateStreamingReply, isModelLoaded, loadSelectedModel, syncSystemPromptIfNeeded } from "../llm/litertManager";
import { buildCompactVoiceContext, inferMoodFromText, trimToCompleteSentence } from "../llm/localVoiceProfile";
import { speakLocalOffline, stopLocalSpeech } from "../voice/localTtsService";
import { getTelemetrySnapshot } from "./localTelemetry";
import { warmTtsEngines } from "../sherpa/sherpaVoiceEngine";
import { captureOfflineStt, finishActiveOfflineCapture, stopActiveOfflineCapture, warmPreferredOfflineStt } from "./offlineSttAdapter";
import { cleanSpokenText } from "../voice/ttsClauseBuffer";

const POST_TTS_TAIL_MS = 320;
const ERROR_BACKOFF_MS = [1200, 2500, 4000];
const MAX_CONSECUTIVE_STT_ERRORS = 3;
const FATAL_STT_REASONS = new Set([
  "stt_error_12", "stt_error_13", "stt_error_9",
  "speech_recognizer_unavailable", "mic_permission_denied",
  "needs_RECORD_AUDIO", "offline_stt_not_compiled", "wav_converter_unavailable",
]);

let loopActive = false;
let loopToken = 0;
let nextTurnTimer = null;
let activeRecorder = null;
let ttsWarmedOnce = false;
let sttWarmedOnce = false;
let pendingExplicitStop = false;
let cachedVoicePaths = null; // { hiPath, enPath, hasHi, hasEn }
let currentPhase = "IDLE";

export const markExplicitEndSession = () => {
  pendingExplicitStop = true;
};

const setPhase = (nextPhase) => {
  if (currentPhase === nextPhase) return;
  currentPhase = nextPhase;
  console.log(`[offline:state] ${nextPhase}`);
};

const clearLoopTimers = () => {
  if (nextTurnTimer) { clearTimeout(nextTurnTimer); nextTurnTimer = null; }
};

const setStatus = (label, orbState = "listening", isThinking = false) => {
  emitHudUpdate({ ephemeralAction: label, orbState });
  try { useSessionStore.setState({ orbState, isThinking }); } catch { /* safe ignore */ }
};

const mapEngineName = (raw = "") => {
  const s = String(raw || "").toLowerCase();
  if (s.includes("sherpa")) return "sherpa";
  if (s.includes("fallback")) return "fallback";
  if (s.includes("expo")) return "expo";
  return s || "none";
};

const speakClauseAwait = (text, emotion = "neutral", token, onFirstAudio, skipPreStop = false) =>
  new Promise((resolve) => {
    if (!text || token !== loopToken) {
      resolve({ ttsSrc: "none", ttsMode: "none", synthMs: 0, bufMs: 0, playMs: 0, endDriftMs: 0, aborted: true });
      return;
    }
    const wallStart = Date.now();
    let settled = false;
    let deadmanTimer = null;

    const finish = (info = {}) => {
      if (settled) return;
      settled = true;
      if (deadmanTimer) clearTimeout(deadmanTimer);
      try { useSessionStore.setState({ isSpeaking: false }); } catch { /* ignore */ }
      resolve({
        ttsSrc: mapEngineName(info.engine),
        ttsMode: info.ttsMode || "audiotrack",
        ttsCache: info.ttsCache || "na",
        tier0Cache: info.tier0Cache || "miss",
        segments: Number(info.segments) || 1,
        synthMs: Number(info.synthMs) || 0,
        bufMs: Number(info.bufMs) || 0,
        playMs: Number(info.playMs) || Math.max(0, Date.now() - wallStart),
        endDriftMs: Number(info.endDriftMs) || 0,
        aborted: Boolean(info.aborted || token !== loopToken),
      });
    };

    // Show honest SYNTHESIZING state BEFORE real audio starts (no fake early SPEAKING!)
    setPhase("SYNTHESIZING");
    deadmanTimer = setTimeout(() => finish({ engine: "timeout", aborted: true }), 30000);

    speakLocalOffline(text, {
      emotion,
      skipPreStop,
      voicePaths: cachedVoicePaths,
      isAborted: () => token !== loopToken,
      onStart: (_ms, eng) => {
        setPhase("SPEAKING");
        try { useSessionStore.setState({ isSpeaking: true, isThinking: false, orbState: "speaking" }); } catch { /* ignore */ }
        onFirstAudio?.(eng || "sherpa");
      },
      onDone: (info) => finish(info),
      onError: () => finish({ engine: "error" }),
    })
      .then((res) => {
        if (res?.aborted || res?.engine === "sherpa_onnx") finish(res);
      })
      .catch(() => finish({ engine: "error" }));
  });

const createSerialTtsQueue = (token, speechEndMs, reportSpeaking, reportSynthesizing) => {
  const queue = []; let running = false; let drainResolvers = [];
  let firstAudioMs = 0; let ttsEnterMs = 0; let totalSynthMs = 0; let totalBufMs = 0; let totalPlayMs = 0;
  let lastDriftMs = 0; let chunksPlayed = 0; let primarySrc = "none"; let primaryMode = "none";
  let cacheSummary = "hit"; let tier0Summary = "miss";
  const maybeDrain = () => {
    if (!running && !queue.length) { const list = drainResolvers; drainResolvers = []; list.forEach((r) => r()); }
  };
  const pump = async () => {
    if (running) return;
    running = true;
    while (queue.length && token === loopToken) {
      const { text, emotion } = queue.shift();
      reportSynthesizing?.();
      if (!ttsEnterMs) ttsEnterMs = Math.max(1, Date.now() - speechEndMs);
      const stats = await speakClauseAwait(text, emotion, token, () => {
        if (!firstAudioMs) firstAudioMs = Math.max(1, Date.now() - speechEndMs);
        reportSpeaking?.();
      }, chunksPlayed > 0);
      if (stats.aborted || token !== loopToken) { queue.length = 0; break; }
      chunksPlayed += stats.segments || 1; totalSynthMs += stats.synthMs;
      totalBufMs += stats.bufMs || 0; totalPlayMs += stats.playMs; lastDriftMs = stats.endDriftMs || 0;
      if (stats.ttsCache === "miss") cacheSummary = "miss";
      if (stats.tier0Cache === "hit") tier0Summary = "hit";
      if (stats.ttsSrc && stats.ttsSrc !== "none") primarySrc = stats.ttsSrc;
      if (stats.ttsMode && stats.ttsMode !== "none") primaryMode = stats.ttsMode;
    }
    running = false; maybeDrain();
  };
  return {
    enqueue(text, emotion = "neutral") { if (text && token === loopToken) { queue.push({ text, emotion }); pump(); } },
    cancel() { queue.length = 0; maybeDrain(); },
    waitForDrain() { return !running && !queue.length ? Promise.resolve() : new Promise((r) => drainResolvers.push(r)); },
    getStats: () => ({
      ttsSrc: primarySrc, ttsMode: primaryMode, ttsCache: chunksPlayed > 0 ? cacheSummary : "na",
      tier0Cache: tier0Summary, ttsEnterMs, ttfaMs: firstAudioMs, chunks: chunksPlayed,
      synthMs: totalSynthMs, bufMs: totalBufMs, playMs: totalPlayMs, endDriftMs: lastDriftMs,
    }),
  };
};

const refreshRuntimeVoiceCaps = async (force = false) => {
  if (!force && cachedVoicePaths) {
    return { hasHi: cachedVoicePaths.hasHi, hasEn: cachedVoicePaths.hasEn };
  }
  const vm = getLocalConfigSync().voiceModels || {};
  const [hiPath, enPath] = await Promise.all([
    getInstalledModelPath(vm.hindiVoiceId || "hi_IN-rohan-medium"),
    getInstalledModelPath(vm.englishVoiceId || "en_US-ryan-medium"),
  ]);
  cachedVoicePaths = { hiPath, enPath, hasHi: Boolean(hiPath), hasEn: Boolean(enPath) };
  setRuntimeVoiceCaps({ hasHi: cachedVoicePaths.hasHi, hasEn: cachedVoicePaths.hasEn });
  return { hasHi: cachedVoicePaths.hasHi, hasEn: cachedVoicePaths.hasEn };
};

const ensureEnginesWarmedBeforeMic = async () => {
  await hydrateAmbientBuffer().catch(() => {});
  const vm = getLocalConfigSync().voiceModels || {};
  if (!cachedVoicePaths) await refreshRuntimeVoiceCaps(true);
  // Lazy-load secondary Hindi voice on-demand when English/Auto is active (saves ~3.2s boot + RAM!)
  const sttLang = vm.sttLanguage || "auto";
  const enId = vm.englishVoiceId || "en_US-ryan-medium";
  const hiId = vm.hindiVoiceId || "hi_IN-rohan-medium";
  const ttsRate = Number(getLocalConfigSync().tts?.rate) || 0.98;
  const toWarm = sttLang === "hi" && cachedVoicePaths?.hiPath
    ? [hiId]
    : cachedVoicePaths?.enPath
      ? [enId]
      : cachedVoicePaths?.hiPath ? [hiId] : [];
  const tier0Seed = sttLang === "hi" ? ["नमस्ते, मैं तैयार हूँ।"] : ["Hey! I'm ready whenever you are."];
  if (toWarm.length && !ttsWarmedOnce) {
    ttsWarmedOnce = true;
    setPhase("BOOT_WARMING");
    setStatus("Warming offline voice…", "thinking", true);
    await warmTtsEngines(toWarm, tier0Seed, ttsRate).catch(() => {});
  }
  if (!sttWarmedOnce) {
    sttWarmedOnce = true;
    setPhase("BOOT_WARMING");
    setStatus("Warming speech engine…", "thinking", true);
    await warmPreferredOfflineStt().catch(() => {});
    getInstalledModelPath("streaming-zipformer-en-20m")
      .then((p) => console.log(`[offline:stt_hint] stream_en_installed=${Boolean(p)}`))
      .catch(() => {});
  }
};

export const runSingleOfflineMicTurn = async ({ onStatus, token = loopToken } = {}) => {
  const report = (label, orb, thinking = false) => {
    setStatus(label, orb, thinking);
    onStatus?.(label);
  };

  setPhase("LISTENING");
  const initWake = getWakeSnapshot();
  const listenLabel =
    initWake.state === "AMBIENT_STANDBY" && initWake.settings?.wakeGateEnabled
      ? 'Standby · Say "Hey Flow"'
      : "Offline · Listening…";
  report(listenLabel, initWake.state === "AMBIENT_STANDBY" ? "idle" : "listening", false);
  const stt = await captureOfflineStt({
    onPartial: (partial) => {
      if (token !== loopToken || !partial) return;
      const clipped = partial.length > 64 ? `…${partial.slice(-63)}` : partial;
      emitHudUpdate({ ephemeralAction: `Listening: ${clipped}`, orbState: "listening" });
    },
  });
  if (token !== loopToken || stt.aborted) return { ok: false, stopped: true };
  console.log(
    `[offline:stt] src=${stt.sttSrc} ok=${Boolean(stt.ok)} filtered=${Boolean(stt.filtered)} reason=${stt.reason || "none"} record_ms=${stt.recordMs} stt_ms=${stt.sttMs} trim_pct=${stt.trimPct} dedup=${stt.deduped} chars=${stt.text.length}`
  );
  if (!stt.ok || !stt.text) {
    return { ok: false, sttSrc: stt.sttSrc, sttMs: stt.sttMs, reason: stt.reason || "empty_speech" };
  }
  const alphaLen = stt.text.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, "").length;
  if (alphaLen < 2) {
    return { ok: false, sttSrc: stt.sttSrc, sttMs: stt.sttMs, reason: "no_speech" };
  }

  // Soft <150ms acknowledgment haptic right on speech end (zero audio focus grab!)
  try { Haptics.selectionAsync().catch(() => {}); } catch { /* ignore */ }

  // Wake-word gate: side-talk stays silent & feeds selective ambient RAG buffer (0 LLM/TTS!)
  const wakeSnap = getWakeSnapshot();
  const wakeCfg = wakeSnap.settings;
  const speechEndMs = stt.speechEndMs > 0 ? stt.speechEndMs : Math.max(0, Date.now() - (stt.sttMs || 0));
  const voiceCaps = await refreshRuntimeVoiceCaps();
  const ttsQueue = createSerialTtsQueue(
    token,
    speechEndMs,
    () => report("Offline · Speaking…", "speaking", false),
    () => report("Preparing voice…", "thinking", true)
  );
  const wakeRes = await runOfflineWakeCheck({
    text: stt.text,
    speechStartMs: Number(stt.speechStartMs) || 0,
    wakeSnap,
    voiceCaps,
    ttsQueue,
    sttSrc: stt.sttSrc,
  });
  if (!wakeRes.proceed) return wakeRes.result;
  const commandText = wakeRes.commandText;
  const hit = matchOfflineIntent(commandText, voiceCaps);

  let route = "intent";
  let backendUsed = getLocalConfigSync().backend || "cpu";
  let tokPerSec = 0;
  let llmTtftMs = 0;
  let llmTotalMs = 0;
  let llmReqMs = 0;
  let llmResolveMs = 0;
  let outTok = 0;
  let reply = "";
  let rawReply = "";
  let spokenText = "";

  if (hit) {
    if (hit.action?.type === "STOP_SPEECH") {
      await stopOfflineTurnLoop(true);
      return { ok: true, stopped: true, sttSrc: stt.sttSrc, route: "intent" };
    }
    if (hit.action) await executeDeviceAction(hit.action);
    reply = cleanSpokenText(hit.reply || "");
    rawReply = hit.reply || "";
    spokenText = reply;
    if (reply) ttsQueue.enqueue(reply, hit.emotion || inferMoodFromText(reply));
    await ttsQueue.waitForDrain();
  } else {
    route = "llm";
    setPhase("THINKING");
    if (!isModelLoaded()) {
      report("Offline · Loading LLM…", "thinking", true);
      try {
        await loadSelectedModel();
      } catch (err) {
        if (token !== loopToken) return { ok: false, stopped: true };
        ttsQueue.enqueue("Local LLM load nahi hua. Offline AI settings check karein.", "empathetic");
        await ttsQueue.waitForDrain();
        return { ok: false, reason: err?.message || "llm_load_failed", sttSrc: stt.sttSrc };
      }
    } else {
      syncSystemPromptIfNeeded();
    }

    report("Offline · Thinking…", "thinking", true);
    const batInfo = /\b(?:battery|charge|charging|charger|percent|%)\b|बैटरी/i.test(commandText)
      ? await getBatteryInfo().catch(() => null)
      : null;
    const grounded = composeGroundedContext({
      queryText: commandText,
      batteryInfo: batInfo,
      audioRoute: useSessionStore.getState().audioInputSource || "phone",
      ambientItems: wakeCfg.ambientMemoryEnabled ? getAmbientItemsSync() : [],
      activeClaims: wakeCfg.ambientMemoryEnabled ? getActiveClaimsSync() : [],
    });
    if (grounded.mode === "direct" && grounded.directReply) {
      reply = grounded.directReply;
      ttsQueue.enqueue(reply, "focused");
      await ttsQueue.waitForDrain();
      setPhase("COOLDOWN");
      setWakeSessionState("FOLLOWUP_WINDOW", { mode: "offline", action: "post_reply" });
      return { ok: true, transcript: stt.text, reply, route: "tool_direct", sttSrc: stt.sttSrc };
    }
    const ambientSnippet = wakeCfg.ambientMemoryEnabled ? retrieveAmbientContextSync(commandText, { maxItems: 2, maxChars: 180 }) : "";
    const promptBase = buildCompactVoiceContext(commandText, { focusSnippet: ambientSnippet, recentTurns: [] });
    const promptText = grounded.factsBlock ? `${promptBase}\n${grounded.factsBlock}` : promptBase;

    const res = await generateStreamingReply(promptText, { sttMs: stt.sttMs, mode: "offline_only", plainVoiceMode: true });
    if (token !== loopToken) { ttsQueue.cancel(); return { ok: false, stopped: true }; }
    llmReqMs = res?.reqTs ? Math.max(0, res.reqTs - speechEndMs) : 0;
    llmResolveMs = res?.resolveTs ? Math.max(0, res.resolveTs - speechEndMs) : 0;
    backendUsed = res?.backend || backendUsed;
    tokPerSec = Number(res?.telemetry?.tokPerSec || getTelemetrySnapshot().avgTokPerSec || 0);
    llmTtftMs = Number(res?.telemetry?.ttftMs) || 0;
    llmTotalMs = Number(res?.telemetry?.llmTotalMs) || 0;
    outTok = Number(res?.telemetry?.outputTokens) || 0;
    if (res?.action) await executeDeviceAction(res.action);
    rawReply = String(res?.rawText || "").trim();
    const cleaned = cleanSpokenText(res?.stopReason === "max_tokens" ? trimToCompleteSentence(res?.reply || "") : (res?.reply || ""));
    const verified = verifyOfflineReply({
      reply: cleaned, userQuery: commandText, facts: grounded.facts,
      fallbackDirectReply: grounded.directReply, modelId: res?.modelId || getLocalConfigSync().selectedModelId,
    });
    reply = verified.text;
    if (reply) ttsQueue.enqueue(reply, res?.emotion || inferMoodFromText(reply));
    spokenText = reply;
    if (typeof __DEV__ !== "undefined" && __DEV__) {
      console.log(`[offline:debug] stt="${commandText.slice(0, 120)}" llm_raw="${rawReply.slice(0, 160)}" tts_text="${spokenText.slice(0, 160)}" verified_replaced=${verified.replaced} caps=hi:${voiceCaps.hasHi}/en:${voiceCaps.hasEn}`);
    }
    await ttsQueue.waitForDrain();
  }

  setPhase("COOLDOWN");
  setWakeSessionState("FOLLOWUP_WINDOW", { mode: "offline", action: "post_reply" });
  const ts = ttsQueue.getStats();
  const ttfaMs = ts.ttfaMs || 0;
  const totalPostSpeechMs = Date.now() - speechEndMs;
  if (typeof __DEV__ !== "undefined" && __DEV__ && route === "llm") {
    console.log(`[offline:micro] llm_req_ms=${llmReqMs} llm_resolve_ms=${llmResolveMs} tts_enter_ms=${ts.ttsEnterMs} tts_first_play_ms=${ttfaMs}`);
  }
  console.log(
    `[offline:turn] stt_src=${stt.sttSrc} stt_ms=${stt.sttMs} record_ms=${stt.recordMs} trim_pct=${stt.trimPct} filtered=${Boolean(stt.filtered)} route=${route} backend=${backendUsed} tok_s=${tokPerSec} out_tok=${outTok} llm_ttft_ms=${llmTtftMs} llm_total_ms=${llmTotalMs} tts_mode=${ts.ttsMode} tts_cache=${ts.ttsCache} tier0_cache=${ts.tier0Cache} tts_gen_ms=${ts.synthMs} tts_play_ms=${ts.playMs} ttfa_ms=${ttfaMs} end_drift_ms=${ts.endDriftMs} total_post_speech_ms=${totalPostSpeechMs} gemini_calls=0`
  );
  return { ok: true, transcript: stt.text, reply, route, sttSrc: stt.sttSrc, ttsSrc: ts.ttsSrc };
};

/** Tap-to-stop shortcut: ends recording immediately and transcribes/finalizes (0ms wait). */
export const finishOfflineListeningNow = () => finishActiveOfflineCapture();

export const stopOfflineTurnLoop = async (isBargeIn = true, explicitStop = false) => {
  const isUserEnd = Boolean(explicitStop || pendingExplicitStop);
  pendingExplicitStop = false;
  if (isUserEnd) resetOfflineGreetingDedupe();
  loopActive = false;
  loopToken += 1;
  clearLoopTimers();
  cancelPendingPrewarm(cancelLocalGeneration);
  try { cancelLocalGeneration(); } catch { /* ignore */ }
  try { await stopActiveOfflineCapture(); } catch { /* ignore */ }
  try { await stopLocalSpeech(isBargeIn); } catch { /* ignore */ }
  try {
    const activeNow = useSessionStore.getState().isActive;
    useSessionStore.setState({ isSpeaking: false, isThinking: false, orbState: activeNow ? "listening" : "idle" });
  } catch { /* ignore */ }
  setPhase("IDLE");
  emitHudUpdate({ ephemeralAction: null, orbState: "idle" });
  const stoppedToken = loopToken;
  scheduleOfflineGreetingPrewarm({
    explicitStop: isUserEnd,
    delayMs: 1500,
    caps: getRuntimeVoiceCaps(),
    isModelLoadedFn: isModelLoaded,
    generateReplyFn: generateStreamingReply,
    getBatteryFn: getBatteryInfo,
    userName: useAuthStore.getState().user?.name || useSessionStore.getState().userName || "",
    audioSource: useSessionStore.getState().audioInputSource || "phone",
    sessionGreetingEnabled: getWakeSnapshot().settings.sessionGreetingEnabled,
    cancelLlmFn: cancelLocalGeneration,
    shouldAbortFn: () => loopActive || stoppedToken !== loopToken,
  });
};

export const startOfflineTurnLoop = ({ recorder = null, onStatus, onRecordingChange, onError } = {}) => {
  activeRecorder = recorder || null;
  if (loopActive) return;
  loopActive = true;
  loopToken += 1;
  markOfflineSessionStarted(cancelLocalGeneration);
  const myToken = loopToken;
  let consecutiveFails = 0;

  const stopWithError = (reason, sttSrc = "android_offline_stt") => {
    const msg =
      sttSrc === "sherpa_whisper"
        ? `Whisper STT error (${reason}) — tap orb to retry.`
        : `Offline STT unavailable (${reason}) — download Whisper or install offline speech pack. Tap orb to retry.`;
    console.warn(`[offline:loop] auto-loop stopped src=${sttSrc} reason=${reason} fails=${consecutiveFails} mode=tap_to_talk`);
    loopActive = false;
    clearLoopTimers();
    onRecordingChange?.(false);
    setStatus("Offline · Tap mic to retry", "idle", false);
    onError?.(msg);
  };

  const tick = async () => {
    if (!loopActive || myToken !== loopToken) return;
    onRecordingChange?.(true);
    let result = null;
    try {
      result = await runSingleOfflineMicTurn({ recorder: activeRecorder, onStatus, token: myToken });
    } catch (err) {
      result = { ok: false, reason: err?.message || "offline_turn_exception" };
      console.warn("[offline:turn] error:", result.reason);
    } finally {
      onRecordingChange?.(false);
    }
    if (!loopActive || myToken !== loopToken || result?.stopped) return;

    if (result?.ok) {
      consecutiveFails = 0;
      nextTurnTimer = setTimeout(tick, POST_TTS_TAIL_MS);
      return;
    }

    handleOfflineLoopError({
      result,
      consecutiveFails,
      maxFails: MAX_CONSECUTIVE_STT_ERRORS,
      backoffMs: ERROR_BACKOFF_MS,
      fatalReasons: FATAL_STT_REASONS,
      onStop: (r, src, fails) => { consecutiveFails = fails; stopWithError(r, src); },
      onRetry: (fails, delayMs, r, quiet) => {
        consecutiveFails = fails;
        if (!quiet) console.warn(`[offline:loop] retry ${fails}/${MAX_CONSECUTIVE_STT_ERRORS} reason=${r} backoff_ms=${delayMs}`);
        nextTurnTimer = setTimeout(tick, delayMs);
      },
    });
  };

  (async () => {
    await hydrateWakeSettings().catch(() => {});
    const caps = await refreshRuntimeVoiceCaps(true).catch(() => ({ hasHi: false, hasEn: false }));
    await ensureEnginesWarmedBeforeMic().catch(() => {});
    if (!loopActive || myToken !== loopToken) return;
    await runOfflineBootGreeting({
      myToken,
      isStillActive: () => loopActive && myToken === loopToken,
      caps,
      getBatteryFn: getBatteryInfo,
      userName: useAuthStore.getState().user?.name || useSessionStore.getState().userName || "",
      audioSource: useSessionStore.getState().audioInputSource || "phone",
      fallbackMemory: useSessionStore.getState().memoryItems?.[0]?.text || "",
      createQueue: createSerialTtsQueue,
      setStatus,
    });
    if (loopActive && myToken === loopToken) tick();
  })();
};

export const isOfflineLoopActive = () => loopActive;
export const getOfflineVoiceCaps = () => getRuntimeVoiceCaps();
