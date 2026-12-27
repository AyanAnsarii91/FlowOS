import { useEffect, useRef } from "react";
import { useSessionStore } from "../../store/useSessionStore";
import {
  addFaceDownListener,
  addShakeListener,
  startSensorWatch,
  stopSensorWatch,
} from "../../services/native/system/telemetry/sensorsService";

/**
 * Session-scoped hardware sensor hook (zero idle battery drain):
 * - Face-down: marks isMutedBySensor=true during active session, resumes when flipped back up.
 * - Shake: wakes / resumes listening when active and not currently speaking.
 */
export const useSessionSensors = (isActive) => {
  const mutedRef = useRef(false);

  useEffect(() => {
    if (!isActive) {
      if (mutedRef.current) {
        mutedRef.current = false;
        useSessionStore.setState({ isMutedBySensor: false });
      }
      return undefined;
    }

    let unsubFaceDown = null;
    let unsubShake = null;

    try {
      if (typeof startSensorWatch === "function") {
        startSensorWatch().catch(() => {});
      }

      if (typeof addFaceDownListener === "function") {
        unsubFaceDown = addFaceDownListener((e) => {
          const isFaceDown = Boolean(e?.isFaceDown);
          if (isFaceDown === mutedRef.current) return;
          mutedRef.current = isFaceDown;
          if (isFaceDown) {
            console.log("[sensors] face_down -> muted");
            useSessionStore.setState({ isMutedBySensor: true, orbState: "idle" });
          } else {
            console.log("[sensors] face_up -> resumed");
            const st = useSessionStore.getState();
            useSessionStore.setState({
              isMutedBySensor: false,
              orbState: st.isSpeaking ? "speaking" : st.isActive ? "listening" : "idle",
            });
          }
        });
      }

      if (typeof addShakeListener === "function") {
        unsubShake = addShakeListener(() => {
          const st = useSessionStore.getState();
          if (!st.isActive || st.isSpeaking) return;
          console.log("[sensors] shake -> wake");
          mutedRef.current = false;
          useSessionStore.setState({ isMutedBySensor: false, orbState: "listening" });
        });
      }
    } catch (err) {
      console.warn("[sensors] setup error:", err?.message || String(err));
    }

    return () => {
      try { unsubFaceDown?.remove?.(); } catch { /* ignore */ }
      try { unsubShake?.remove?.(); } catch { /* ignore */ }
      try { if (typeof stopSensorWatch === "function") stopSensorWatch().catch(() => {}); } catch { /* ignore */ }
      if (mutedRef.current) {
        mutedRef.current = false;
        useSessionStore.setState({ isMutedBySensor: false });
      }
    };
  }, [isActive]);
};
