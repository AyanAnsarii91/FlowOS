import { useEffect } from "react";
import { AppState } from "react-native";
import { addPanicStopListener, addWindowChangedListener } from "../services/native/system/skydiveControlService";
import { clearAnnotations } from "../services/native/ui/annotationOverlayService";
import {
  addAudioDeviceChangeListener,
  addNetworkChangeListener,
  startContextWatch,
  stopContextWatch,
} from "../services/native/system/contextService";
import { addHeadsetEventListener, addPowerEventListener } from "../services/native/system/triggersService";
import { getForegroundAppFallback, hasUsagePermission } from "../services/native/system/usageStatsService";
import { sendControlFrame } from "../services/native/voice/voiceService";
import { setHudStatus } from "../services/hudBridge";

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

    const unsubAudio = addAudioDeviceChangeListener((e) => {
      if (e?.connected) {
        setHudStatus(e?.deviceName ? `Audio · ${e.deviceName}` : "Audio connected", "listening", 2000);
      }
    });

    const unsubNet = addNetworkChangeListener((e) => {
      if (e && e.isOnline === false) {
        setHudStatus("Offline mode", "idle", 2200);
      }
    });

    const unsubHeadset = addHeadsetEventListener((e) => {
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
