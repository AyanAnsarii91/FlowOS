import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useSessionStore } from "../../store/useSessionStore";
import { useAuthStore } from "../../store/useAuthStore";
import { API_BASE_URL } from "../../config/apiConfig";
import { executeDeviceAction, setPendingAction } from "../../services/actions/actionExecutor";
import { dispatchAvatarEmote } from "../../avatar/bridge/emoteDispatcher";
import { pickAutoEmoteForReply } from "../../avatar/emotes/casualEmoteMapper";
import { matchLocalFastPath } from "../../services/actions/localFastPath";
import { clearPendingInstall, getPendingInstall } from "../../services/actions/recipes/playstore";
import { addPackageInstalledListener } from "../../services/native/system/accessibility/accessibilityService";
import { abandonDuckFocus, requestDuckFocus } from "../../services/native/voice/audioFocusService";
import { emitHudUpdate } from "../../services/hudBridge";
import { emitVisualLoopStateWs, getHybridVoiceFlags, handleVisionAnswerAudio, playWithHybridSherpa, pushHybridWakeConfig, speakActionOutcome, speakNeuralPlainText, stopLocalSherpa } from "./ambientOutcomeAudio";
import { tryInboundCallVoiceReply } from "../../services/calling/callAgentRuntime";
import { resolvePendingVoiceConfirm, waitForVoiceConfirmation } from "../../services/visualAgent/visualVoiceBridge";
import { useSessionSensors } from "../sync/useSessionSensors";
import { useDeviceContextSync } from "../sync/useDeviceContextSync";
import {
  addVoiceListener,
  isNativeVoiceAvailable,
  sendControlFrame,
  startVoiceService,
  stopVoiceService,
} from "../../services/native/voice/voiceService";
import { getBatteryInfo } from "../../services/native/system/device/deviceUtilsService";
import {
  createOnlineWakeConfigSync,
  hydrateWakeSettings,
  pauseFollowupWindow,
  resumeFollowupWindow,
  setWakeSessionState,
  subscribeWakeState,
} from "../../services/wake/wakeSessionController";
import {
  disableSessionMicRouting,
  enableSessionMicRouting,
  getRecorderMeteringDb,
  startChunkRecording,
  stopChunkRecording,
} from "../../services/audio/audioService";
import { emitExternalSpeechState } from "../../services/audio/speechService";
import { buildAccurateVisemeTimeline } from "../../avatar/engine/lipsync/visemeEngine";
import { inferGestureAndEmotion } from "../../avatar/engine/lipsync/visemeScheduler";
import { isOfflineOnlySync } from "../../services/offline/core/offlineModeStore";
import { startOfflineTurnLoop, stopOfflineTurnLoop } from "../../services/offline/core/offlineTurnLoop";

const POLL_MS = 100;
const SPEECH_ONSET_DB = -34;
const SILENCE_DB = -38;
const SILENCE_ENDPOINT_MS = 550;
const MIN_SPEECH_MS = 400;
const MIN_PEAK_DB = -24;
const MAX_CHUNK_MS = 8000;
const IDLE_RECYCLE_MS = 10000;
const POST_TTS_GUARD_MS = 300;

/**
 * Unified ambient voice loop:
 * - On native EAS dev builds with FlowVoiceService: runs Kotlin foreground PCM + WebSocket service.
 * - Otherwise (Expo Go / older builds): runs the Smart VAD expo-audio chunk loop as fallback.
 */
export const useAmbientLoop = ({
  isActive,
  isAwake = false,
  isSpeaking,
  isThinking,
  recorder,
  onChunkReady,
  setRecordingState,
  setError,
}) => {
  const pollRef = useRef(null);
  const tailTimerRef = useRef(null);
  const runningRef = useRef(false);
  const wasSpeakingRef = useRef(false);
  const onChunkRef = useRef(onChunkReady);
  const isAwakeRef = useRef(isAwake);
  const appStateRef = useRef(AppState.currentState);
  const peakDbRef = useRef(-Infinity);
  const isRecordingRef = useRef(false);
  const nativeRunningRef = useRef(false);
  onChunkRef.current = onChunkReady;
  isAwakeRef.current = isAwake;

  const useNative = isNativeVoiceAvailable();
  useSessionSensors(isActive);
  useDeviceContextSync(isActive);

  // Monitor AppState + 3s heartbeat while active
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      const micState = useNative ? (nativeRunningRef.current ? "listening" : "stopped") : (isRecordingRef.current ? "recording" : "idle");
      console.log(`[mic] state=${micState} reason=app_state_${prev}_to_${nextState} active=${isActive} native=${useNative}`);
    });
    if (!isActive || useNative) return () => sub.remove();

    const heartbeat = setInterval(() => {
      const db = getRecorderMeteringDb(null);
      const dbLabel = typeof db === "number" && Number.isFinite(db) ? `${db.toFixed(1)}dB` : "n/a";
      const peakLabel = Number.isFinite(peakDbRef.current) ? `${peakDbRef.current.toFixed(1)}dB` : "n/a";
      console.log(`[ambient:heartbeat] appState=${appStateRef.current} | isRecording=${isRecordingRef.current} | db=${dbLabel} | peakDb=${peakLabel}`);
    }, 3000);
    return () => { sub.remove(); clearInterval(heartbeat); };
  }, [isActive, useNative]);

  // Native Foreground Service path (survives backgrounding & lock screen)
  useEffect(() => {
    if (!useNative || !isActive) return undefined;
    if (isOfflineOnlySync()) {
      console.log("[offline] routing foreground mic to local turn loop (WS skipped)");
      emitHudUpdate({ ephemeralAction: "Offline · Listening…" });
      startOfflineTurnLoop({
        recorder,
        onRecordingChange: (rec) => setRecordingState(Boolean(rec)),
        onError: (msg) => setError?.(msg),
      });
      return () => {
        stopOfflineTurnLoop(true).catch(() => {});
        setRecordingState(false);
      };
    }

    const token = useAuthStore.getState().token || "";
    const durationSec = useSessionStore.getState().sessionDuration || 1800;
    let replySpeakTimer = null;
    let pendingReplyMeta = null;
    let nativePlaybackEventsSeen = false;
    let lastUserTranscript = "";
    let lastFastPathType = "";
    let lastFastPathAt = 0;
    let lastActionKey = "";
    let lastActionAt = 0;
    let lastActionRequestId = null;

    const resetOverlayLabel = () => {
      if (useSessionStore.getState().ephemeralAction) useSessionStore.setState({ ephemeralAction: null });
      emitHudUpdate({ ephemeralAction: null, orbState: useSessionStore.getState().isActive ? "listening" : "idle" });
    };

    const stopNativeSpeaking = (isBargeIn = false) => {
      if (replySpeakTimer) { clearTimeout(replySpeakTimer); replySpeakTimer = null; }
      pendingReplyMeta = null;
      const activeNow = useSessionStore.getState().isActive;
      useSessionStore.setState({ isSpeaking: false, orbState: activeNow ? "listening" : "idle" });
      emitExternalSpeechState(isBargeIn ? { phase: "barge_in", isSpeaking: false, amplitude: 0 } : { isSpeaking: false, amplitude: 0 });
      try { abandonDuckFocus().catch(() => {}); } catch { /* safe ignore */ }
    };

    const startNativeSpeaking = (meta, overrideDurationMs = 0) => {
      if (replySpeakTimer) clearTimeout(replySpeakTimer);
      try { requestDuckFocus().catch(() => {}); } catch { /* safe ignore */ }
      const built = buildAccurateVisemeTimeline({ text: meta?.text || "", durationMs: overrideDurationMs > 0 ? overrideDurationMs : 0 });
      const { gesture, emotion } = inferGestureAndEmotion({ text: meta?.text || "", action: meta?.action || null, emotion: meta?.emotion || "neutral", avatarAction: meta?.avatarAction || "none" });
      const finalMs = overrideDurationMs > 0 ? overrideDurationMs + 250 : built.durationMs;
      useSessionStore.setState({ isSpeaking: true, orbState: "speaking" });
      emitExternalSpeechState({
        phase: "prepare", timeline: built.timeline, durationMs: finalMs, source: built.source,
        mood: emotion,
        energy: built.cues?.hasExclamation ? 1.18 : 1.0,
        gesture,
        emotion,
      });
      emitExternalSpeechState({
        isSpeaking: true,
        positionMs: 0,
        timeline: built.timeline,
        durationMs: finalMs,
        source: built.source,
        mood: emotion,
        energy: built.cues?.hasExclamation ? 1.18 : 1.0,
        gesture,
        emotion,
      });
      replySpeakTimer = setTimeout(() => {
        replySpeakTimer = null;
        stopNativeSpeaking(false);
      }, finalMs);
    };

    let startTimer = null;
    let started = false;
    const wakeCfgSync = createOnlineWakeConfigSync({
      sendControlFrame,
      getBatteryInfo,
      getAudioSource: () => useSessionStore.getState().audioInputSource || "phone",
    });
    hydrateWakeSettings().then(() => { if (started) wakeCfgSync.push(); }).catch(() => {});
    const unsubWakeCfg = subscribeWakeState((snap) => { if (started && snap?.settings) wakeCfgSync.push(); });
    enableSessionMicRouting();
    startTimer = setTimeout(() => {
      started = true;
      startVoiceService({ serverUrl: API_BASE_URL, token, sessionDurationMs: durationSec * 1000 });
      setRecordingState(true);
    }, 250);

    const subs = [
      addVoiceListener("onTranscript", (e) => {
        console.log("[FlowVoice] transcript:", e?.text, e?.isReply ? "(reply)" : "");
        if (!e?.isReply && e?.text) {
          lastUserTranscript = String(e.text);
          if (resolvePendingVoiceConfirm(lastUserTranscript)) return;
          if (tryInboundCallVoiceReply(lastUserTranscript)) return;
          const fastAction = matchLocalFastPath(lastUserTranscript);
          if (fastAction) {
            const val = fastAction.payload?.direction || fastAction.payload?.action || "";
            const t0 = Date.now();
            lastFastPathType = fastAction.type;
            lastFastPathAt = t0;
            useSessionStore.setState({ ephemeralAction: `${fastAction.type} ${val}`.trim() });
            emitHudUpdate({ ephemeralAction: `${fastAction.type} ${val}`.trim() });
            setTimeout(() => {
              if (useSessionStore.getState().ephemeralAction === `${fastAction.type} ${val}`.trim()) {
                resetOverlayLabel();
              }
            }, 1800);
            executeDeviceAction(fastAction).then((res) => {
              console.log(`[fast-path] action=${fastAction.type} val=${val} ms=${Date.now() - t0}`);
              if (res?.ok === false && res?.code) {
                speakActionOutcome(res, lastUserTranscript);
              }
            }).catch(() => {});
          }
        }
        if (e?.isReply && e?.text) {
          const st = useSessionStore.getState();
          if (st.avatarEnabled) {
            const ae = pickAutoEmoteForReply({ userText: lastUserTranscript, replyText: e.text, prefs: st.avatarPrefs });
            if (ae) dispatchAvatarEmote(ae, { physicsPreset: st.avatarPrefs?.physicsPreset, speed: st.avatarPrefs?.emoteSpeed });
          }
          if (st.voiceOutputMode === "local_sherpa") {
            playWithHybridSherpa(e.text, {
              ttsSkipped: e?.ttsSkipped ?? null,
              onPostDone: () => setWakeSessionState("FOLLOWUP_WINDOW", { mode: "online", action: "post_playback" }),
            }).catch((err) => console.warn("[hybrid:voice] err=", err?.message || String(err)));
            return;
          }
          pendingReplyMeta = {
            text: e.text,
            action: e?.action || null,
            emotion: e?.emotion || "neutral",
            avatarAction: e?.avatarAction || "none",
          };
          // Fallback for older native builds that don't emit onPlaybackStart yet
          if (!nativePlaybackEventsSeen) {
            if (replySpeakTimer) clearTimeout(replySpeakTimer);
            replySpeakTimer = setTimeout(() => {
              if (!nativePlaybackEventsSeen && pendingReplyMeta) {
                startNativeSpeaking(pendingReplyMeta, 0);
              }
            }, 220);
          }
        }
      }),
      addVoiceListener("onPlaybackStart", (e) => {
        nativePlaybackEventsSeen = true;
        const dur = Number(e?.durationMs) || 0;
        if (pendingReplyMeta) startNativeSpeaking(pendingReplyMeta, dur);
        else startNativeSpeaking({ text: "" }, dur);
      }),
      addVoiceListener("onPlaybackEnd", () => {
        stopNativeSpeaking();
        // Start follow-up countdown strictly AFTER greeting/reply audio playback ends
        setWakeSessionState("FOLLOWUP_WINDOW", { mode: "online", action: "post_playback" });
      }),
      addVoiceListener("onPlaybackRms", (e) => {
        const rms = Number(e?.rms);
        if (Number.isFinite(rms) && useSessionStore.getState().isSpeaking) {
          emitExternalSpeechState({ isSpeaking: true, amplitude: Math.max(0.35, Math.min(0.85, rms * 1.4)) });
        }
      }),
      addVoiceListener("onBargeIn", () => {
        console.log("[FlowVoice] barge-in detected");
        stopNativeSpeaking(true);
        stopLocalSherpa().catch(() => {});
        resetOverlayLabel();
        setWakeSessionState("AWAKE_LISTENING", { mode: "online", action: "barge_in" });
      }),
      addVoiceListener("wake_state", (e) => {
        if (e?.state) {
          setWakeSessionState(String(e.state), { mode: "online", action: "ws_sync" });
        }
      }),
      addVoiceListener("onServiceState", (e) => {
        const running = Boolean(e?.running);
        nativeRunningRef.current = running;
        console.log(`[mic] state=${running ? "listening" : "stopped"} reason=native_service_state wsError=${e?.wsError || "none"}`);
        if (e?.wsConnected) { wakeCfgSync.push(true); pushHybridWakeConfig().catch(() => {}); }
        setRecordingState(running);
      }),
      addVoiceListener("onAction", async (e) => {
        const rawType = String(e?.type ?? "").trim();
        const lowerType = rawType.toLowerCase();
        if (!lowerType || lowerType === "none" || lowerType === "null" || lowerType === "undefined" || lowerType === "noop") {
          resetOverlayLabel();
          return;
        }
        const upperType = rawType.toUpperCase();
        if (upperType === lastFastPathType && Date.now() - lastFastPathAt < 2500) {
          console.log(`[fast-path] skipped duplicate server action=${upperType}`);
          return;
        }
        const rawPayloadStr = typeof e?.payload === "string" ? e.payload : JSON.stringify(e?.payload || {});
        const actionKey = `${upperType}:${rawPayloadStr}`;
        const reqId = e?.requestId ?? null;
        const nowTs = Date.now();
        if (
          (reqId != null && reqId === lastActionRequestId) ||
          (actionKey === lastActionKey && nowTs - lastActionAt < 2500)
        ) {
          console.log(`[FlowVoice] skipped duplicate action=${upperType} (dedupe 2.5s)`);
          return;
        }
        lastActionKey = actionKey;
        lastActionAt = nowTs;
        if (reqId != null) lastActionRequestId = reqId;
        const actionLabel = rawType.replace(/_/g, " ");
        const isVisualAction = upperType === "SCREEN_QUERY" || upperType === "VISUAL_TASK";
        try {
          if (isVisualAction) { pauseFollowupWindow(); emitVisualLoopStateWs(true); }
          const actionStart = Date.now();
          useSessionStore.setState({ ephemeralAction: actionLabel });
          emitHudUpdate({ ephemeralAction: actionLabel });
          const payload = typeof e?.payload === "string" ? JSON.parse(e.payload) : e?.payload || {};
          const execStart = Date.now();
          const callbacks = {
            onNarrate: (msg) => { if (msg) speakNeuralPlainText(msg).catch(() => {}); },
            confirmAction: ({ prompt }) => waitForVoiceConfirmation({ prompt, onSpeak: speakNeuralPlainText }),
          };
          const { skipTts, replyLangOverride } = await getHybridVoiceFlags();
          const s = useSessionStore.getState();
          const res = await executeDeviceAction({ type: rawType, payload }, { callbacks, skipTts, replyLangOverride, autoSendExplicitMessage: s.autoSendExplicitMessage ?? true, isAvatarEnabled: Boolean(s.avatarEnabled), avatarPrefs: s.avatarPrefs, callingPrefs: s.callingPrefs, userName: s.userName });
          const execMs = Date.now() - execStart;
          let narrateMs = "skip";
          let visionExtra = "";
          if (res?.isVisionAnswer) {
            const vRes = await handleVisionAnswerAudio(res, lastUserTranscript);
            narrateMs = vRes.narrateMs;
            visionExtra = vRes.visionExtra;
          } else if (!res?.narratedInLoop && (res?.ok === false || res?.waitingForConfirm === true || res?.narrate === true)) {
            const narrStart = Date.now();
            if (res?.code) await speakActionOutcome(res, lastUserTranscript);
            else if (res?.message) await speakNeuralPlainText(res.message);
            narrateMs = Date.now() - narrStart;
          }
          console.log(
            `[action:timing] type=${upperType} reqId=${reqId ?? "none"} exec_ms=${execMs} narrate_ms=${narrateMs}${visionExtra} total_ms=${Date.now() - actionStart}`
          );
        } catch (err) {
          console.warn("[FlowVoice] action dispatch error:", err?.message);
          speakActionOutcome("Action complete nahi ho paya.");
        } finally {
          if (isVisualAction) { emitVisualLoopStateWs(false); resumeFollowupWindow(12000); }
          resetOverlayLabel();
        }
      }),
    ];

    const unsubInstall = addPackageInstalledListener(({ packageName, label, isUpdate }) => {
      if (isUpdate) return;
      const watch = getPendingInstall();
      const appName = label || watch?.appName || packageName;
      console.log(`[install] completed label=${appName} pkg=${packageName}`);
      if (watch) clearPendingInstall();
      setPendingAction({ type: "APP_INSTALLED", appName, packageName, ts: Date.now() });
      // TODO: re-enable local TTS later (speakFallback)
    });

    return () => {
      if (startTimer) clearTimeout(startTimer);
      stopNativeSpeaking();
      subs.forEach((s) => s?.remove?.());
      unsubInstall?.();
      unsubWakeCfg?.();
      if (started) stopVoiceService();
      disableSessionMicRouting();
      setRecordingState(false);
    };
  }, [useNative, isActive, recorder, setRecordingState]);

  // Fallback SCO management for JS expo-audio loop
  useEffect(() => {
    if (useNative || !isActive) return undefined;
    enableSessionMicRouting();
    return () => { disableSessionMicRouting(); };
  }, [useNative, isActive]);

  // Fallback JS Smart VAD loop (used when FlowVoiceService is unavailable)
  useEffect(() => {
    if (useNative) return undefined;
    let cancelled = false;

    const clearTimers = () => {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      if (tailTimerRef.current) { clearTimeout(tailTimerRef.current); tailTimerRef.current = null; }
    };

    const stopAndCleanup = async () => {
      clearTimers();
      if (runningRef.current) {
        runningRef.current = false;
        isRecordingRef.current = false;
        await stopChunkRecording(recorder);
        setRecordingState(false);
      }
    };

    const startVadCycle = async () => {
      if (cancelled || !isActive || isSpeaking || isThinking || runningRef.current) return;
      runningRef.current = true;
      const started = await startChunkRecording(recorder);
      if (!started.ok || cancelled) {
        runningRef.current = false;
        isRecordingRef.current = false;
        setRecordingState(false);
        if (!started.ok && !cancelled) {
          setError?.(started.error);
          setTimeout(() => { if (!cancelled && isActive) startVadCycle(); }, 600);
        }
        return;
      }

      isRecordingRef.current = true;
      peakDbRef.current = -Infinity;
      setRecordingState(true);

      const cycleStart = Date.now();
      let speechStartedAt = 0;
      let lastSpeechAt = 0;
      let peakDb = -Infinity;
      let finishing = false;

      const finishCycle = async (shouldUpload, reason) => {
        if (finishing) return;
        finishing = true;
        clearTimers();

        const { uri } = await stopChunkRecording(recorder);
        isRecordingRef.current = false;
        setRecordingState(false);
        runningRef.current = false;

        if (cancelled || useSessionStore.getState().isSpeaking) return;

        if (shouldUpload && uri) {
          if (Number.isFinite(peakDb) && peakDb < MIN_PEAK_DB) {
            console.log(`[ambient] skipped low-volume chunk (peak=${peakDb.toFixed(1)}dB)`);
          } else {
            console.log(`[ambient] chunk uploaded (${reason}) | appState=${appStateRef.current} | peak=${Number.isFinite(peakDb) ? peakDb.toFixed(1) : "n/a"}dB`);
          try { await onChunkRef.current?.(uri); } catch (e) { console.warn("[ambient] upload error:", e?.message); }
          }
        }
        if (isActive && !useSessionStore.getState().isSpeaking && !useSessionStore.getState().isThinking && !cancelled) {
          setTimeout(() => { if (!cancelled) startVadCycle(); }, 200);
        }
      };

      pollRef.current = setInterval(() => {
        if (cancelled || finishing) return;
        const now = Date.now();
        const elapsed = now - cycleStart;
        const db = getRecorderMeteringDb(recorder);
        if (typeof db !== "number" || !Number.isFinite(db)) {
          if (elapsed >= 4500) finishCycle(true, "no_metering_fallback");
          return;
        }
        if (db > peakDb) { peakDb = db; peakDbRef.current = db; }
        if (!speechStartedAt) {
          if (db >= SPEECH_ONSET_DB) { speechStartedAt = now; lastSpeechAt = now; }
          else if (elapsed >= IDLE_RECYCLE_MS) finishCycle(false, "no_speech_idle");
          return;
        }
        if (db >= SILENCE_DB) lastSpeechAt = now;
        if (now - lastSpeechAt >= SILENCE_ENDPOINT_MS) {
          finishCycle(now - speechStartedAt >= MIN_SPEECH_MS, "silence_endpoint");
        } else if (elapsed >= MAX_CHUNK_MS) {
          finishCycle(true, "max_cap_8s");
        }
      }, POLL_MS);
    };

    if (isActive && !isSpeaking && !isThinking) {
      if (wasSpeakingRef.current) {
        wasSpeakingRef.current = false;
        tailTimerRef.current = setTimeout(() => {
          if (!cancelled && !useSessionStore.getState().isSpeaking) startVadCycle();
        }, POST_TTS_GUARD_MS);
      } else {
        startVadCycle();
      }
    } else {
      if (isSpeaking) wasSpeakingRef.current = true;
      stopAndCleanup();
    }

    return () => { cancelled = true; stopAndCleanup(); };
  }, [useNative, isActive, isSpeaking, isThinking, recorder, setRecordingState, setError]);
};
