import { useEffect, useRef } from "react";
import {
  cancelActiveTransfer,
  isPalmShareTransferActive,
} from "../../services/palmshare/core/palmShareController";
import { getGestureOverlayHint } from "../../services/palmshare/capture/palmShareGestureController";
import { getFocusOverlayPill } from "../../services/focus/focusMonitor";
import { getFileOverlayPill } from "../../services/actions/files/fileHudBus";
import {
  addOverlayStopListener,
  canDrawOverlays,
  clearHighlight,
  hideMascot,
  hideOverlay,
  showMascot,
  showStatusPill,
} from "../../services/native/ui/skydiveExtrasService";

const hideAllOverlays = () => {
  try { hideMascot(); } catch { /* safe ignore */ }
  try { clearHighlight(); } catch { /* safe ignore */ }
  try { hideOverlay(); } catch { /* safe ignore */ }
};

/**
 * Syncs FlowOS's active background session with the native WindowManager overlay:
 * - Shows floating mascot + top status pill when isActive && appState === "background"
 * - Updates mascot animation state ("idle" | "listening" | "thinking" | "speaking") and pill label
 * - Subscribes to the red Stop button to end the session cleanly
 * - Hides everything when returning to foreground, stopping the session, or unmounting
 */
export const useOverlaySync = ({
  isActive,
  appState,
  orbState = "idle",
  actionLabel = null,
  screenActive = false,
  onStopSession,
}) => {
  const showingRef = useRef(false);
  const onStopRef = useRef(onStopSession);
  onStopRef.current = onStopSession;

  const shouldShow = Boolean(isActive) && appState === "background";

  // Wire red Stop button listener while active
  useEffect(() => {
    if (!isActive) return undefined;
    let unsub = null;
    try {
      if (typeof addOverlayStopListener === "function") {
        unsub = addOverlayStopListener(() => {
          if (isPalmShareTransferActive()) {
            console.log("[overlay] Stop button pressed — cancelling active PalmShare transfer");
            cancelActiveTransfer();
            return;
          }
          console.log("[overlay] Stop button pressed — ending session");
          hideAllOverlays();
          showingRef.current = false;
          try { onStopRef.current?.(); } catch { /* safe ignore */ }
        });
      }
    } catch { /* safe ignore */ }
    return () => {
      try {
        if (typeof unsub === "function") unsub();
        else unsub?.remove?.();
      } catch { /* safe ignore */ }
    };
  }, [isActive]);

  // Show / update / hide mascot and status pill based on background state
  useEffect(() => {
    let cancelled = false;

    if (!shouldShow) {
      if (showingRef.current) {
        showingRef.current = false;
        hideAllOverlays();
      }
      return undefined;
    }

    const syncOverlay = async () => {
      try {
        const res = await canDrawOverlays();
        const allowed = Boolean(res?.granted ?? res);
        const mappedState =
          orbState === "speaking" || orbState === "thinking" || orbState === "listening"
            ? orbState
            : "idle";
        // Priority: Voice > PalmShare > File HUD > FocusMate Nudge > FocusMate Timer
        const gestureHint = getGestureOverlayHint();
        const filePill = getFileOverlayPill();
        const focusPill = getFocusOverlayPill();
        const pillText = actionLabel
          ? String(actionLabel).slice(0, 32)
          : gestureHint
            ? String(gestureHint).slice(0, 34)
            : filePill
              ? String(filePill).slice(0, 34)
              : focusPill?.priority === "nudge"
                ? focusPill.text
                : screenActive
                  ? "● Live · Share"
                  : focusPill?.priority === "timer"
                    ? focusPill.text
                    : "FlowOS · Listening";
        console.log(`[overlay] canDrawOverlays=${allowed} state=${mappedState} screenActive=${screenActive} label="${pillText}"`);
        if (cancelled || !allowed) return;

        // Suppress duplicate floating orb during active background screen share (single clean pill only)
        if (screenActive) {
          try { hideMascot(); } catch { /* safe ignore */ }
        } else {
          await showMascot({ x: 0.86, y: 0.78, sizeDp: 48, state: mappedState, normalized: true });
        }
        await showStatusPill(pillText);
        showingRef.current = true;
      } catch (err) {
        console.warn("[overlay] sync error:", err?.message || String(err));
      }
    };

    syncOverlay();
    return () => { cancelled = true; };
  }, [shouldShow, orbState, actionLabel, screenActive]);

  // Always clean up on unmount
  useEffect(() => () => {
    showingRef.current = false;
    hideAllOverlays();
  }, []);
};
