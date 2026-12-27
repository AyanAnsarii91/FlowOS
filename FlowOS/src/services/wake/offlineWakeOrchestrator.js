/**
 * Offline wake-word gate, boot greeting, and idle LLM greeting pre-warm orchestrator.
 * Extracted from offlineTurnLoop.js so both files stay clean and well below 500 lines.
 */
import { evaluateWakeGate } from "./wakeWordGate";
import { getTopPendingAmbientItem, recordAmbientCandidate } from "./ambientMemoryBuffer";
import {
  composeSessionGreeting,
  hasFreshCachedLlmGreeting,
  saveCachedLlmGreeting,
} from "./sessionGreetingComposer";
import { buildBootGreetingText, setWakeSessionState } from "./wakeSessionController";

let prewarming = false;
let prewarmTimer = null;
let activeSessionId = 0;
let lastGreetingPlayedAt = 0;
const GREETING_DEDUPE_MS = 60 * 1000;

export const getActiveSessionId = () => activeSessionId;

export const cancelPendingPrewarm = (cancelLlmFn = null) => {
  if (prewarmTimer) {
    clearTimeout(prewarmTimer);
    prewarmTimer = null;
  }
  if (prewarming) {
    prewarming = false;
    try { cancelLlmFn?.(); } catch { /* safe ignore */ }
  }
};

export const markOfflineSessionStarted = (cancelLlmFn = null) => {
  activeSessionId += 1;
  cancelPendingPrewarm(cancelLlmFn);
  return activeSessionId;
};

export const resetOfflineGreetingDedupe = () => {
  lastGreetingPlayedAt = 0;
};

const buildPrewarmPrompt = ({ language = "en", userName = "", batteryPct = -1, isCharging = false, audioSource = "phone", topPendingText = "" }) => {
  const hour = new Date().getHours();
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const batNote = typeof batteryPct === "number" && batteryPct > 0
    ? `battery=${batteryPct}%${isCharging ? " charging" : ""}`
    : "battery=unknown";
  const nameNote = userName ? `user=${String(userName).trim().split(/\s+/)[0]}` : "";
  const taskNote = topPendingText ? `pending="${String(topPendingText).slice(0, 60)}"` : "";
  const langRule = language === "hi"
    ? "Write 1 short warm Hindi sentence in Devanagari script (max 14 words)."
    : "Write 1 short crisp English sentence (max 14 words).";
  return [
    `Generate a fresh voice session greeting for FlowOS offline assistant.`,
    [part, nameNote, batNote, `audio=${audioSource}`, taskNote].filter(Boolean).join(", "),
    langRule,
    "Plain spoken sentence only. No quotes, markdown, or emojis.",
  ].join(" ");
};

/**
 * Evaluates offline STT text against the wake gate before invoking intents or LLM.
 * Returns { proceed: true, commandText, action } or { proceed: false, result }.
 */
export const runOfflineWakeCheck = async ({ text, speechStartMs = 0, wakeSnap, voiceCaps, ttsQueue, sttSrc }) => {
  const wakeCfg = wakeSnap.settings;
  const gate = evaluateWakeGate({
    text,
    state: wakeSnap.state,
    nowMs: Date.now(),
    speechStartMs,
    followupUntilMs: wakeSnap.followupUntilMs,
    strictness: wakeCfg.wakeStrictness,
    wakeGateEnabled: wakeCfg.wakeGateEnabled,
  });

  if (gate.action === "ignore") {
    recordAmbientCandidate(text, {
      enabled: wakeCfg.ambientMemoryEnabled,
      canSyncOnline: false,
      mode: "offline",
    }).catch(() => {});
    setWakeSessionState("AMBIENT_STANDBY", { mode: "offline", action: gate.reason || "ignore" });
    return { proceed: false, result: { ok: true, ignored: true, sttSrc, route: "ambient" } };
  }

  if (gate.action === "sleep") {
    setWakeSessionState("AMBIENT_STANDBY", { mode: "offline", action: "sleep" });
    return { proceed: false, result: { ok: true, ignored: true, sttSrc, route: "sleep" } };
  }

  if (gate.action === "wake_only") {
    setWakeSessionState("AWAKE_LISTENING", { mode: "offline", action: "wake_only" });
    const ack = voiceCaps.hasHi && !voiceCaps.hasEn ? "जी, सुन रहा हूँ।" : "Listening.";
    ttsQueue.enqueue(ack, "happy");
    await ttsQueue.waitForDrain();
    setWakeSessionState("FOLLOWUP_WINDOW", { mode: "offline", action: "post_wake" });
    return { proceed: false, result: { ok: true, transcript: text, reply: ack, route: "wake", sttSrc } };
  }

  setWakeSessionState("AWAKE_LISTENING", { mode: "offline", action: gate.action, cmdChars: gate.commandText.length });
  return { proceed: true, commandText: gate.commandText || text, action: gate.action };
};

/**
 * Plays the offline boot greeting (cached LFM 2.5 greeting first, composer fallback)
 * and opens the FOLLOWUP_WINDOW strictly AFTER audio playback completes.
 */
export const runOfflineBootGreeting = async ({
  myToken,
  isStillActive,
  caps,
  getBatteryFn,
  userName = "",
  audioSource = "phone",
  fallbackMemory = "",
  createQueue,
  setStatus,
}) => {
  // Suppress duplicate greeting on background->foreground bounce or abrupt restart within 60s
  if (lastGreetingPlayedAt > 0 && Date.now() - lastGreetingPlayedAt < GREETING_DEDUPE_MS) {
    console.log(`[wake:greet] skipped duplicate greeting (${Date.now() - lastGreetingPlayedAt}ms since last)`);
    return null;
  }
  const language = caps.hasHi && !caps.hasEn ? "hi" : "en";
  const greeting = await buildBootGreetingText({
    mode: "offline",
    language,
    getBatteryFn,
    getTopPendingFn: getTopPendingAmbientItem,
    composeFn: composeSessionGreeting,
    userName,
    audioSource,
    fallbackMemory,
  });
  if (!greeting?.text || !isStillActive()) return null;
  lastGreetingPlayedAt = Date.now();
  console.log(`[wake:greet] mode=offline source=${greeting.source || "template_fallback"} lang=${language}`);
  const gq = createQueue(
    myToken,
    Date.now(),
    () => setStatus("Offline · Speaking…", "speaking", false),
    () => setStatus("Preparing voice…", "thinking", true)
  );
  gq.enqueue(greeting.text, "happy");
  await gq.waitForDrain();
  if (isStillActive()) {
    setWakeSessionState("FOLLOWUP_WINDOW", { mode: "offline", action: "post_greeting" });
  }
  return greeting;
};

/**
 * Pre-generates 1 fresh greeting via the warm local LLM (e.g. LFM 2.5) while idle
 * or ending a session, storing it in AsyncStorage for instant 0ms next-session boot.
 */
export const prewarmNextOfflineGreeting = async ({
  caps = {},
  isModelLoadedFn,
  generateReplyFn,
  getBatteryFn,
  userName = "",
  audioSource = "phone",
  sessionGreetingEnabled = true,
  shouldAbortFn = () => false,
} = {}) => {
  if (!sessionGreetingEnabled || prewarming || !isModelLoadedFn?.() || shouldAbortFn()) return false;
  const language = caps.hasHi && !caps.hasEn ? "hi" : "en";
  const alreadyFresh = await hasFreshCachedLlmGreeting(language);
  if (alreadyFresh || shouldAbortFn()) return false;

  prewarming = true;
  try {
    const [bat, pending] = await Promise.all([
      getBatteryFn?.().catch(() => ({ level: -1, isCharging: false })) || Promise.resolve({ level: -1, isCharging: false }),
      getTopPendingAmbientItem().catch(() => null),
    ]);
    if (shouldAbortFn()) return false;
    const prompt = buildPrewarmPrompt({
      language,
      userName,
      batteryPct: bat?.level,
      isCharging: Boolean(bat?.isCharging),
      audioSource,
      topPendingText: pending?.text || "",
    });
    const res = await generateReplyFn(prompt, { mode: "offline_only", plainVoiceMode: true });
    if (shouldAbortFn()) return false;
    const candidate = String(res?.reply || "").trim();
    if (!candidate) return false;
    return await saveCachedLlmGreeting(candidate, { language, model: res?.modelId || "local_llm" });
  } catch (err) {
    console.warn("[wake:greet] offline prewarm skipped:", err?.message || err);
    return false;
  } finally {
    prewarming = false;
  }
};

export const scheduleOfflineGreetingPrewarm = ({
  explicitStop = false,
  sessionToken = activeSessionId,
  delayMs = 1500,
  shouldAbortFn,
  cancelLlmFn = null,
  ...rest
} = {}) => {
  cancelPendingPrewarm(cancelLlmFn);
  // NEVER prewarm on abrupt restart / appState bounce — only on genuine End Session
  if (!explicitStop) {
    console.log("[wake:greet] prewarm skipped (not explicit End Session)");
    return false;
  }
  prewarmTimer = setTimeout(() => {
    prewarmTimer = null;
    if (sessionToken !== activeSessionId || shouldAbortFn?.()) {
      console.log("[wake:greet] prewarm cancelled (new session started)");
      return;
    }
    prewarmNextOfflineGreeting({
      shouldAbortFn: () => sessionToken !== activeSessionId || Boolean(shouldAbortFn?.()),
      ...rest,
    }).catch(() => {});
  }, delayMs);
  return true;
};

export const handleOfflineLoopError = ({
  result,
  consecutiveFails,
  maxFails,
  backoffMs,
  fatalReasons,
  onStop,
  onRetry,
}) => {
  const reason = String(result?.reason || "stt_error");
  const sttSrc = result?.sttSrc || "android_offline_stt";
  if ((reason === "no_speech" || reason === "non_speech_artifact") && (sttSrc === "sherpa_whisper" || sttSrc === "sherpa_stream_en")) {
    onRetry(0, 400, reason, true);
    return;
  }
  if (fatalReasons.has(reason)) { onStop(reason, sttSrc, consecutiveFails); return; }
  const nextFails = consecutiveFails + 1;
  if (nextFails >= maxFails) { onStop(reason, sttSrc, nextFails); return; }
  const delayMs = (backoffMs[nextFails - 1] || 4000) + (reason === "stt_error_8" ? 1000 : 0);
  onRetry(nextFails, delayMs, reason, false);
};
