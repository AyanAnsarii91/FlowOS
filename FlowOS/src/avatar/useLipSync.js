import { useEffect, useRef } from "react";
import { subscribeSpeechState } from "../services/audio/speechService";
import { useSessionStore } from "../store/useSessionStore";

const UPDATE_INTERVAL_MS = 40; // ~25 FPS smooth lip-sync dispatch

/**
 * Drives real-time WebView avatar state, emotion, gestures, and lip-sync
 * via the unified window.FlowAvatar.dispatch(msg) JSON bridge.
 */
export const useLipSync = ({ webViewRef, isReady }) => {
  const isSpeakingStore = useSessionStore((s) => s.isSpeaking);
  const isThinkingStore = useSessionStore((s) => s.isThinking);
  const isActiveStore = useSessionStore((s) => s.isActive);
  const orbState = useSessionStore((s) => s.orbState);

  const activeSpeakingRef = useRef(false);
  const baseAmpRef = useRef(0);
  const phaseRef = useRef(0);
  const timerRef = useRef(null);

  const dispatch = (msg) => {
    try {
      webViewRef.current?.injectJavaScript(
        `window.FlowAvatar && window.FlowAvatar.dispatch(${JSON.stringify(msg)}); true;`
      );
    } catch {
      // Ignore if WebView unmounted
    }
  };

  // Sync high-level avatar mode & emotion
  useEffect(() => {
    if (!isReady) return;
    const mode = isSpeakingStore
      ? "speaking"
      : isThinkingStore
        ? "thinking"
        : isActiveStore
          ? "listening"
          : "idle";
    dispatch({ type: "state", mode });

    const emotion =
      orbState === "alert" ? "sad" : isSpeakingStore ? "happy" : mode === "listening" ? "fun" : "neutral";
    // Keep joy/fun/happy light so megumi.vrm eyelids never squint or close while speaking
    const weight = emotion === "fun" ? 0.06 : emotion === "happy" ? 0.10 : emotion === "neutral" ? 0 : 0.45;
    dispatch({ type: "emotion", name: emotion, weight });
  }, [isReady, isSpeakingStore, isThinkingStore, isActiveStore, orbState]);

  // Listen to real-time speech start/stop/amplitude (Path A: speechService + Path B: native workaround)
  useEffect(() => {
    if (!isReady) return undefined;

    const startModulation = () => {
      if (timerRef.current) return;
      // Let lipSyncEngine own the crisp open/close syllable rhythm around a calm base amplitude
      dispatch({ type: "speech", speaking: true, amplitude: 0.55 });
      timerRef.current = setInterval(() => {
        phaseRef.current += 0.38;
        const base = baseAmpRef.current > 0.05 ? Math.min(0.68, baseAmpRef.current) : 0.55;
        const drift = 0.85 + 0.15 * Math.sin(phaseRef.current * 1.4);
        dispatch({ type: "speech", speaking: true, amplitude: Number((base * drift).toFixed(3)) });
      }, UPDATE_INTERVAL_MS);
    };

    const stopModulation = () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      phaseRef.current = 0;
      baseAmpRef.current = 0;
      dispatch({ type: "speech", speaking: false, amplitude: 0 });
    };

    const unsubscribe = subscribeSpeechState(({ isSpeaking, amplitude, timeline, cues, gesture, emotion }) => {
      activeSpeakingRef.current = Boolean(isSpeaking);
      baseAmpRef.current = typeof amplitude === "number" ? amplitude : isSpeaking ? 0.55 : 0;
      if (isSpeaking) {
        if (emotion) {
          const w = emotion === "happy" || emotion === "playful" ? 0.12 : emotion === "neutral" ? 0 : 0.24;
          dispatch({ type: "emotion", name: emotion, weight: w });
        }
        if (gesture) dispatch({ type: "gesture", name: gesture });
        if (Array.isArray(timeline) && timeline.length > 0) {
          dispatch({ type: "viseme", timeline, cues });
        }
        startModulation();
      } else {
        stopModulation();
      }
    });

    if (isSpeakingStore) {
      activeSpeakingRef.current = true;
      baseAmpRef.current = 0.74;
      startModulation();
    } else if (!activeSpeakingRef.current) {
      stopModulation();
    }

    return () => {
      unsubscribe();
      stopModulation();
    };
  }, [isReady, isSpeakingStore]);
};
