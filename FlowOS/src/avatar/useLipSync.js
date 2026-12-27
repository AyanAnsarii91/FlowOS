import { useEffect, useRef } from "react";
import { subscribeSpeechState } from "../services/audio/speechService";
import { useSessionStore } from "../store/useSessionStore";

/**
 * Single-clock event-driven lip-sync bridge for the WebView 3D avatar.
 * ZERO 40ms setInterval sine spam! Sends only discrete lifecycle events:
 * prepare (metadata + optional audioBase64 for async Web Audio PCM envelope),
 * start (real playback start), anchor (periodic positionMs), stop / barge_in.
 */
export const useLipSync = ({ webViewRef, isReady }) => {
  const isSpeakingStore = useSessionStore((s) => s.isSpeaking);
  const isThinkingStore = useSessionStore((s) => s.isThinking);
  const isActiveStore = useSessionStore((s) => s.isActive);
  const orbState = useSessionStore((s) => s.orbState);
  const ephemeralAction = useSessionStore((s) => s.ephemeralAction);
  const startedRef = useRef(false);
  const preparedRef = useRef(false);

  const dispatch = (msg) => {
    try {
      webViewRef.current?.injectJavaScript(
        `window.FlowAvatar && window.FlowAvatar.dispatch(${JSON.stringify(msg)}); true;`
      );
    } catch {
      // Ignore if WebView unmounted
    }
  };

  // Sync high-level conversational / action state & eye-safe emotion
  useEffect(() => {
    if (!isReady) return;
    let mode = "idle";
    if (isSpeakingStore) mode = "speaking";
    else if (isThinkingStore) mode = "thinking";
    else if (ephemeralAction && /SCREEN|CAMERA|VISION/i.test(ephemeralAction)) mode = "vision_looking";
    else if (ephemeralAction) mode = "action_running";
    else if (isActiveStore) mode = "listening";
    dispatch({ type: "state", mode });
    // Gentle adaptive FPS: smooth 28fps speaking, cool 12fps idle, 5fps thinking (no 2fps slow-mo!)
    const fps = mode === "speaking" ? 28 : (mode === "thinking" || mode === "action_running") ? 5 : 12;
    dispatch({ type: "renderRate", fps });

    const emotion =
      orbState === "alert" ? "sad" : isSpeakingStore ? "happy" : mode === "listening" ? "fun" : "neutral";
    const weight = emotion === "fun" ? 0.06 : emotion === "happy" ? 0.10 : emotion === "neutral" ? 0 : 0.35;
    dispatch({ type: "emotion", name: emotion, weight });
  }, [isReady, isSpeakingStore, isThinkingStore, isActiveStore, orbState, ephemeralAction]);

  // Event-driven playback clock sync (single source of truth, zero bridge polling)
  useEffect(() => {
    if (!isReady) return undefined;

    const unsubscribe = subscribeSpeechState((ev = {}) => {
      if (ev.phase === "prepare") {
        preparedRef.current = true;
        dispatch({
          type: "prepare",
          timeline: ev.timeline || [],
          durationMs: ev.durationMs || 0,
          source: ev.source || "fallback",
          mood: ev.mood || "calm",
          energy: ev.energy || 1.0,
          energyEnv: ev.energyEnv || null,
          audioBase64: ev.audioBase64 || null,
        });
        if (ev.emotion) {
          const w = ev.emotion === "happy" || ev.emotion === "playful" || ev.emotion === "warm" ? 0.12 : 0.22;
          dispatch({ type: "emotion", name: ev.emotion, weight: w });
        }
        if (ev.gesture) dispatch({ type: "gesture", name: ev.gesture });
        return;
      }

      if (ev.phase === "extend") {
        dispatch({
          type: "extend",
          durationMs: ev.durationMs || 0,
          appendEnv: ev.appendEnv || null,
          appendTimeline: ev.appendTimeline || null,
        });
        return;
      }

      if (ev.phase === "anchor") {
        if (startedRef.current && typeof ev.positionMs === "number") {
          dispatch({ type: "anchor", positionMs: ev.positionMs });
        }
        return;
      }

      if (ev.phase === "barge_in") {
        startedRef.current = false;
        preparedRef.current = false;
        dispatch({ type: "barge_in" });
        return;
      }

      if (ev.isSpeaking) {
        if (ev.emotion) {
          const w = ev.emotion === "happy" || ev.emotion === "playful" || ev.emotion === "warm" ? 0.12 : 0.22;
          dispatch({ type: "emotion", name: ev.emotion, weight: w });
        }
        if (ev.gesture) dispatch({ type: "gesture", name: ev.gesture });
        if (!preparedRef.current && Array.isArray(ev.timeline) && ev.timeline.length > 0 && !startedRef.current) {
          preparedRef.current = true;
          dispatch({
            type: "prepare",
            timeline: ev.timeline,
            durationMs: ev.durationMs || 0,
            source: ev.source || "fallback",
            mood: ev.mood || "calm",
            energy: ev.energy || 1.0,
            energyEnv: ev.energyEnv || null,
            audioBase64: ev.audioBase64 || null,
          });
        }
        if (!startedRef.current) {
          startedRef.current = true;
          dispatch({
            type: "start",
            positionMs: typeof ev.positionMs === "number" ? ev.positionMs : 0,
            timeline: ev.timeline || undefined,
            energy: ev.energy || 1.0,
          });
        }
      } else if (startedRef.current || preparedRef.current) {
        startedRef.current = false;
        preparedRef.current = false;
        dispatch({ type: "stop" });
      }
    });

    return () => {
      unsubscribe();
      if (startedRef.current) {
        startedRef.current = false;
        dispatch({ type: "stop" });
      }
    };
  }, [isReady]);
};
