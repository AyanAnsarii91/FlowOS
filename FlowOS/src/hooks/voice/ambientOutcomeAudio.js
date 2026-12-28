import { useSessionStore } from "../../store/useSessionStore";
import client, { narrateActionOutcome } from "../../services/ai/apiClient";
import { abandonDuckFocus, requestDuckFocus } from "../../services/native/voice/audioFocusService";
import { sendControlFrame, stopNativeSpeech } from "../../services/native/voice/voiceService";
import { speakReply } from "../../services/audio/speechService";
import { sanitizeSpokenNarration, shouldSuppressDuplicateNarration } from "../../services/visualAgent/visualVoiceBridge";
import { recordScreenQueryObservation } from "../../services/autonomousAgent/autonomousContextBridge";
import { resumeFollowupWindow } from "../../services/wake/wakeSessionController";
import { getLocalSherpaVoiceReadiness, speakWithLocalSherpa, stopLocalSherpa } from "../../services/offline/hybrid/hybridSherpaSpeaker";
import { getCompanionProfileSync } from "../../services/personalization/companionProfileStore";

export const getHybridVoiceFlags = async () => {
  const mode = useSessionStore.getState().voiceOutputMode || "cloud_neural";
  if (mode !== "local_sherpa") {
    return { skipTts: false, replyLangOverride: null, readiness: { ready: false } };
  }
  const readiness = await getLocalSherpaVoiceReadiness();
  const lang = readiness.isEnglishOnly ? "en" : "auto";
  console.log(`[hybrid:voice] mode=${mode} ready=${Boolean(readiness.ready)} voiceId=${readiness.voiceId || "none"} lang=${lang}`);
  if (!readiness.ready) {
    console.warn("[HybridVoice] local_sherpa selected but no voice downloaded — keeping cloud audio for this turn");
    return { skipTts: false, replyLangOverride: null, readiness };
  }
  return { skipTts: true, replyLangOverride: readiness.isEnglishOnly ? "en" : null, readiness };
};

export const pushHybridWakeConfig = async () => {
  const { skipTts, replyLangOverride } = await getHybridVoiceFlags();
  const p = getCompanionProfileSync();
  const companionPrefs = { defaultDepth: p.defaultDepth, tone: p.tone, languageStyle: p.languageStyle };
  sendControlFrame({ type: "wake_config", skipTts, replyLangOverride, companionPrefs }).catch(() => {});
  return { skipTts, replyLangOverride, companionPrefs };
};

export const playWithHybridSherpa = async (text, { onPostDone = null, ttsSkipped = null } = {}) => {
  const { readiness } = await getHybridVoiceFlags();
  console.log(`[hybrid:voice] trigger len=${String(text || "").length} skipped=${ttsSkipped === null ? "unknown" : Boolean(ttsSkipped)}`);
  try { await stopNativeSpeech(); } catch { /* safe ignore */ }
  try { await requestDuckFocus(); } catch { /* safe ignore */ }
  try {
    const res = await speakWithLocalSherpa(text, {
      voiceId: readiness?.voiceId || null,
      onStart: () => useSessionStore.setState({ isSpeaking: true, orbState: "speaking" }),
      onDone: () => {
        const activeNow = useSessionStore.getState().isActive;
        useSessionStore.setState({ isSpeaking: false, orbState: activeNow ? "listening" : "idle" });
        onPostDone?.();
      },
    });
    if (!res?.ok && !res?.aborted) {
      const note = `Local Sherpa TTS failed: ${res?.reason || "unknown"}`;
      console.warn(`[hybrid:voice] ${note}`);
      useSessionStore.setState({ assistantError: note });
    }
    return res;
  } catch (err) {
    const errMsg = err?.message || String(err);
    console.warn(`[hybrid:voice] synth_ms=0 play_ok=false err=${errMsg}`);
    useSessionStore.setState({ assistantError: `Local Sherpa TTS failed: ${errMsg}` });
    onPostDone?.();
    return { ok: false, reason: errMsg };
  } finally {
    try { await abandonDuckFocus(); } catch { /* safe ignore */ }
  }
};

export { stopLocalSherpa };

/**
 * Plays a base64 neural TTS clip with single-channel audio focus locking
 * (stops native MediaPlayer first, ducks background media, always abandons focus).
 */
export const playBase64WithFocus = async (spoken, audioBase64, lipSync = null) => {
  const playStart = Date.now();
  try {
    try { await stopNativeSpeech(); } catch { /* safe ignore */ }
    try { await requestDuckFocus(); } catch { /* safe ignore */ }
    await speakReply(spoken, {
      audioBase64,
      lipSync,
      onStart: () => useSessionStore.setState({ isSpeaking: true, orbState: "speaking" }),
      onDone: () => {
        const activeNow = useSessionStore.getState().isActive;
        useSessionStore.setState({ isSpeaking: false, orbState: activeNow ? "listening" : "idle" });
      },
    });
    return Date.now() - playStart;
  } finally {
    try { await abandonDuckFocus(); } catch { /* safe ignore */ }
  }
};

/**
 * Speaks a plain text line (e.g. VISUAL_TASK step narration or confirm prompt)
 * via /api/assistant/speak neural TTS with deduplication (each line speaks ONCE).
 * Never touches paused speakFallback().
 */
export const speakNeuralPlainText = async (rawText) => {
  const text = sanitizeSpokenNarration(rawText);
  if (!text || shouldSuppressDuplicateNarration(text)) return false;
  const { skipTts } = await getHybridVoiceFlags();
  if (skipTts) {
    const res = await playWithHybridSherpa(text);
    return Boolean(res?.ok);
  }
  try {
    const { data } = await client.post("/api/assistant/speak", { text }, { timeout: 6500 });
    if (data?.audioBase64) {
      const playMs = await playBase64WithFocus(text, data.audioBase64, data.lipSync || null);
      console.log(`[FlowVoice] visual narration (TTS played) audio_play_ms=${playMs}: ${text}`);
      return true;
    }
  } catch (err) {
    console.warn("[FlowVoice] visual narration /speak error:", err?.message || String(err));
  }
  console.warn("[FlowVoice] visual narration (neural TTS unavailable):", text);
  return false;
};

/**
 * Speaks a structured action outcome via /api/assistant/narrate + neural TTS.
 * Keeps local system TTS (speakFallback) strictly paused.
 */
export const speakActionOutcome = async (outcomeOrText, userTranscript = "") => {
  let spoken = "";
  let audioBase64 = null;
  let lipSync = null;
  const { skipTts } = await getHybridVoiceFlags();
  if (outcomeOrText && typeof outcomeOrText === "object" && outcomeOrText.code) {
    const narrTimer = Date.now();
    const narrated = await narrateActionOutcome({
      code: outcomeOrText.code,
      ok: Boolean(outcomeOrText.ok),
      context: outcomeOrText.context || {},
      userTranscript,
      skipTts,
    });
    console.log(
      `[narrate:timing-split] code=${outcomeOrText.code} http_fetch_ms=${narrated?.httpFetchMs ?? -1} json_parse_ms=${narrated?.jsonParseMs ?? -1} res_bytes=${narrated?.resBytes ?? 0} total_http_ms=${Date.now() - narrTimer}`
    );
    spoken = narrated?.message || narrated?.text || outcomeOrText.message || outcomeOrText.code;
    audioBase64 = narrated?.audioBase64 || null;
    lipSync = narrated?.lipSync || null;
  } else if (typeof outcomeOrText === "string") {
    spoken = outcomeOrText;
  }
  if (!spoken) return;

  if (skipTts && !audioBase64) {
    await playWithHybridSherpa(spoken);
    return;
  }

  if (audioBase64) {
    try {
      const playMs = await playBase64WithFocus(spoken, audioBase64, lipSync);
      console.log(`[FlowVoice] action outcome (TTS played) audio_play_ms=${playMs}: ${spoken}`);
      return;
    } catch (err) {
      console.warn("[FlowVoice] action outcome TTS playback error:", err?.message || String(err));
    }
  }

  console.warn("[FlowVoice] action outcome (neural TTS unavailable, local TTS paused):", spoken);
  // TODO: re-enable local TTS later (speakFallback)
};

export const emitVisualLoopStateWs = (active) =>
  sendControlFrame({ type: "visual_loop_state", active: Boolean(active) }).catch(() => {});

/**
 * Handles SCREEN_QUERY inline Vision TTS playback and sends lastVisionSummary
 * back to the backend WS context for follow-up questions.
 */
export const handleVisionAnswerAudio = async (res, lastUserTranscript = "") => {
  const answerText = String(res?.answer || res?.message || "").trim();
  if (res?.answer) {
    recordScreenQueryObservation({ answer: res.answer, source: res?.source || "screen" });
    sendControlFrame({ type: "context", lastVisionSummary: String(res.answer).slice(0, 220) }).catch(() => {});
  }
  resumeFollowupWindow(12000);
  if (res?.ttsSkipped && answerText) {
    const playStart = Date.now();
    await playWithHybridSherpa(answerText);
    const playMs = Date.now() - playStart;
    return { narrateMs: playMs, visionExtra: ` hybrid_sherpa_ms=${playMs}` };
  }
  if (res?.audioBase64) {
    try {
      const playMs = await playBase64WithFocus(answerText, res.audioBase64, res.lipSync || null);
      console.log(`[FlowVoice] vision answer (TTS played) audio_play_ms=${playMs}: ${answerText}`);
      return { narrateMs: playMs, visionExtra: ` vision_tts_ms=${res.ttsMs || 0} audio_play_ms=${playMs}` };
    } catch (err) {
      console.warn("[FlowVoice] vision answer TTS playback error:", err?.message || String(err));
    }
  }
  if (answerText) {
    const narrStart = Date.now();
    await speakActionOutcome(answerText, lastUserTranscript);
    return { narrateMs: Date.now() - narrStart, visionExtra: "" };
  }
  return { narrateMs: "skip", visionExtra: "" };
};
