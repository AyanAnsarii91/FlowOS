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
import { addUserUnlockListener } from "../../services/native/system/telemetry/contextService";
import { getForegroundAppFallback, getRecentApps, hasUsagePermission } from "../../services/native/system/telemetry/usageStatsService";
import { evaluateHabitNudge, hydrateHabits, recordAppOpen, seedFromUsageStats } from "../../services/habits/habitOrchestrator";
import { isProactiveAllowedByProfile, hydrateCompanionProfile } from "../../services/personalization/companionProfileStore";
import { isVisualTaskRunning } from "../../services/visualAgent/visualActionLoop";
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
      recordAppOpen({ packageName: clean, dedupeMs: 5 * 60 * 1000 }).catch(() => {});
    };

    const maybeSuggestHabit = (reason) => {
      if (!isProactiveAllowedByProfile()) return;
      const st = useSessionStore.getState();
      const voiceState = st.isSpeaking || st.isThinking ? "THINKING" : (st.isAwake ? "AWAKE_LISTENING" : "AMBIENT_STANDBY");
      evaluateHabitNudge({
        voiceState,
        isVisualBusy: isVisualTaskRunning(),
        onPresent: (sug) => {
          if (sug?.prompt) setHudStatus(sug.appLabel ? `Open ${sug.appLabel}?` : "Habit", "idle", 4500);
          if (typeof __DEV__ !== "undefined" && __DEV__) console.log(`[habit] nudge(${reason}) app=${sug?.appLabel}`);
        },
      }).catch(() => {});
    };

    startContextWatch().catch(() => {});
    hydrateHabits().catch(() => {});
    hydrateCompanionProfile().catch(() => {});
    const unsubUnlock = addUserUnlockListener(() => maybeSuggestHabit("user_unlock"));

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
        maybeSuggestHabit("app_resume");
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

    // Gentle UsageStats seeding + background foreground fallback only when granted
    hasUsagePermission()
      .then((granted) => {
        if (!granted) return;
        seedFromUsageStats(getRecentApps).catch(() => {});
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
      unsubUnlock?.();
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
