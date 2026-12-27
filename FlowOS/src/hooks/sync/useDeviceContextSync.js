import { useEffect } from "react";
import { AppState } from "react-native";
import { addPanicStopListener, addWindowChangedListener } from "../../services/native/system/accessibility/skydiveControlService";
import { clearAnnotations } from "../../services/native/ui/annotationOverlayService";
import {
  addAudioDeviceChangeListener,
  addNetworkChangeListener,
  startContextWatch,
  stopContextWatch,
} from "../../services/native/system/telemetry/contextService";
import { addHeadsetEventListener, addPowerEventListener } from "../../services/native/system/accessibility/triggersService";
import { getForegroundAppFallback, hasUsagePermission } from "../../services/native/system/telemetry/usageStatsService";
import { sendControlFrame } from "../../services/native/voice/voiceService";
import { getActiveInputSource, setAudioSourceListener } from "../../services/audio/audioService";
import { useSessionStore } from "../../store/useSessionStore";
import { setHudStatus } from "../../services/hudBridge";

/**
 * Wires proactive OS signals cleanly ONLY while a 30-minute session is active:
 * - Hardware panic stop (double-tap Volume Down) -> clears annotations + resets overlay
 * - Foreground window / UsageStats fallback -> pushes activeApp context frame to liveVoiceWs
 * - Headset/Bluetooth & low-battery events -> lightweight HUD cues (zero polling lag)
 */
export const useDeviceContextSync = (isActive, { onPanicStop } = {}) => {
  useEffect(() => {
    if (!isActive) return undefined;

    let lastActiveApp = "";
    let fgTimer = null;

    const pushActiveApp = (pkg) => {
      const clean = String(pkg || "").trim();
      if (!clean || clean === lastActiveApp || clean === "com.ayan.flowos" || clean === "com.android.systemui") return;
      lastActiveApp = clean;
      sendControlFrame({ type: "context", activeApp: clean }).catch(() => {});
    };

    startContextWatch().catch(() => {});

    const unsubPanic = addPanicStopListener(() => {
      console.warn("[context] PANIC STOP triggered — clearing annotations & halting HUD");
      clearAnnotations().catch(() => {});
      setHudStatus("Panic stop", "idle", 1800);
      try { onPanicStop?.(); } catch { /* safe ignore */ }
    });

    const unsubWindow = addWindowChangedListener((e) => {
      if (e?.packageName) pushActiveApp(e.packageName);
    });

    const setAudioSrc = (src, reason) => {
      try { useSessionStore.getState().setAudioInputSource(src, reason); } catch { /* safe ignore */ }
    };

    setAudioSourceListener((src, reason) => setAudioSrc(src, reason));

    const appStateSub = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        // Preserve explicit user selection (e.g. manual "Buds" toggle) across app resume
        const st = useSessionStore.getState();
        if (st.audioInputSourceReason === "manual_toggle") return;
        setAudioSrc(getActiveInputSource() === "bluetooth" ? "buds" : "phone", "app_resume");
      }
    });

    const unsubAudio = addAudioDeviceChangeListener((e) => {
      if (e?.connected) {
        setAudioSrc("buds", e?.reason || "bt_connected");
        setHudStatus(e?.deviceName ? `Buds · ${e.deviceName}` : "Audio connected", "listening", 2000);
      } else {
        setAudioSrc("phone", e?.reason || "bt_disconnected");
      }
    });

    const unsubNet = addNetworkChangeListener((e) => {
      if (e && e.isOnline === false) {
        setHudStatus("Offline mode", "idle", 2200);
      }
    });

    const unsubHeadset = addHeadsetEventListener((e) => {
      if (e?.type === "wired_headset") {
        setAudioSrc(e?.connected ? "wired" : "phone", e?.connected ? "wired_connected" : "wired_disconnected");
      } else if (e?.type === "bluetooth_acl") {
        setAudioSrc(e?.connected ? "buds" : "phone", e?.connected ? "bt_acl_connected" : "bt_acl_disconnected");
      }
      if (e?.connected) {
        setHudStatus(e?.deviceName ? `Buds · ${e.deviceName}` : "Headset connected", "listening", 2000);
      }
    });

    const unsubPower = addPowerEventListener((e) => {
      if (e?.type === "battery_low") {
        setHudStatus("Battery low", "idle", 2600);
      }
    });

    // Gentle UsageStats fallback only when granted & app is in background (every 15s)
    hasUsagePermission()
      .then((granted) => {
        if (!granted) return;
        fgTimer = setInterval(() => {
          if (AppState.currentState === "background") {
            getForegroundAppFallback()
              .then((res) => {
                if (res?.ok && res?.packageName) pushActiveApp(res.packageName);
              })
              .catch(() => {});
          }
        }, 15000);
      })
      .catch(() => {});

    return () => {
      if (fgTimer) clearInterval(fgTimer);
      setAudioSourceListener(null);
      appStateSub?.remove?.();
      unsubPanic?.();
      unsubWindow?.();
      unsubAudio?.();
      unsubNet?.();
      unsubHeadset?.();
      unsubPower?.();
      stopContextWatch().catch(() => {});
    };
  }, [isActive, onPanicStop]);
};
