import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useAudioRecorder } from "expo-audio";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeepAwake } from "expo-keep-awake";
import * as Haptics from "expo-haptics";
import { AlertTriangle, Headphones, Mic, Moon, Play, Sparkles, Square, Sun, Volume2 } from "lucide-react-native";

import { useSessionStore } from "../../store/useSessionStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";
import { useAmbientLoop } from "../../hooks/voice/useAmbientLoop";
import { useProactiveLoop } from "../../hooks/voice/useProactiveLoop";
import { useVoiceBargeIn } from "../../hooks/voice/useVoiceBargeIn";
import { useOverlaySync } from "../../hooks/sync/useOverlaySync";
import { useLiveStreamSync } from "../../hooks/sync/useLiveStreamSync";
import { startBackgroundSession, stopBackgroundSession } from "../../services/session/backgroundSessionService";
import { configureAudioMode, requestMicPermission, SPEECH_RECORDING_OPTIONS, stopChunkRecording } from "../../services/audio/audioService";
import { stopSpeaking } from "../../services/audio/speechService";
import OrbVisualizer from "../../components/orb/OrbVisualizer";
import SessionOverlayBadges from "../../components/orb/SessionOverlayBadges";
import FileJarvisHud from "../../components/files/FileJarvisHud";
import LiveStreamControls from "../../components/orb/live/LiveStreamControls";
import LocalEnginePill from "../../components/orb/LocalEnginePill";
import GeminiLiveOverlay from "../../components/orb/live/GeminiLiveOverlay";
import StatusPill from "../../components/common/StatusPill";
import { clearPendingAction, executeDeviceAction, getPendingAction } from "../../services/actions/actionExecutor";
import { subscribeHudUpdates } from "../../services/hudBridge";
import { isOfflineOnlySync } from "../../services/offline/core/offlineModeStore";
import { finishOfflineListeningNow, isOfflineLoopActive, markExplicitEndSession } from "../../services/offline/core/offlineTurnLoop";
import { getWakeSnapshot, subscribeWakeState } from "../../services/wake/wakeSessionController";

const TEST_UTTERANCE = "Dost bol raha hai 4 baje movie chalte hain";
const formatTimer = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function KeepAwakeGuard() {
  useKeepAwake("flowos-session");
  return null;
}

export default function FlowScreen() {
  const { theme, isDark, toggleTheme } = useAppTheme();
  const { orbSize, horizontalPadding, isCompact, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [checkingFriend, setCheckingFriend] = useState(false);
  const [wakeSnap, setWakeSnap] = useState(() => getWakeSnapshot());
  useEffect(() => subscribeWakeState(setWakeSnap), []);
  const [localError, setLocalError] = useState(null);
  const [pendingBadge, setPendingBadge] = useState(null);
  const [appState, setAppState] = useState(AppState.currentState);
  const [micMuted, setMicMuted] = useState(false);
  const live = useLiveStreamSync();
  const ephemeralAction = useSessionStore((s) => s.ephemeralAction || null);

  const isActive = useSessionStore((s) => s.isActive);
  const isAwake = useSessionStore((s) => s.isAwake);
  const sessionDuration = useSessionStore((s) => s.sessionDuration);
  const timeRemaining = useSessionStore((s) => s.timeRemaining);
  const orbState = useSessionStore((s) => s.orbState);
  const audioInputSource = useSessionStore((s) => s.audioInputSource || "phone");
  const isRecording = useSessionStore((s) => s.isRecording);
  const isThinking = useSessionStore((s) => s.isThinking);
  const isSpeaking = useSessionStore((s) => s.isSpeaking);
  const mediaDucking = useSessionStore((s) => s.mediaDucking);
  const lastInteractionAt = useSessionStore((s) => s.lastInteractionAt);
  const assistantError = useSessionStore((s) => s.assistantError);
  const companionName = useSessionStore((s) => s.companionName);

  const startSession = useSessionStore((s) => s.startSession);
  const endSession = useSessionStore((s) => s.endSession);
  const tickTimer = useSessionStore((s) => s.tickTimer);
  const setOrbState = useSessionStore((s) => s.setOrbState);
  const wakeNow = useSessionStore((s) => s.wakeNow);
  const toggleEarbuds = useSessionStore((s) => s.toggleEarbuds);
  const setMicPermissionStatus = useSessionStore((s) => s.setMicPermissionStatus);
  const setRecordingState = useSessionStore((s) => s.setRecordingState);
  const simulateAlert = useSessionStore((s) => s.simulateAlert);
  const handleAssistantCheck = useSessionStore((s) => s.handleAssistantCheck);
  const handleAssistantAudioCheck = useSessionStore((s) => s.handleAssistantAudioCheck);
  const handleProactiveCheckIn = useSessionStore((s) => s.handleProactiveCheckIn);

  const handleChunkReady = useCallback(async (uri) => {
    const res = await handleAssistantAudioCheck(uri, "owner");
    if (!res?.ok) setLocalError(res?.error || "Voice check failed.");
  }, [handleAssistantAudioCheck]);

  const offlineRecorder = useAudioRecorder(SPEECH_RECORDING_OPTIONS);

  useAmbientLoop({
    isActive,
    isAwake,
    isSpeaking,
    isThinking,
    recorder: offlineRecorder,
    onChunkReady: handleChunkReady,
    setRecordingState,
    setError: setLocalError,
  });

  useProactiveLoop({ isActive, isSpeaking, isThinking, lastInteractionAt, onTrigger: handleProactiveCheckIn });
  useVoiceBargeIn({ isActive, isSpeaking, recorder: null, onBargeIn: wakeNow });

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => setAppState(next));
    const unsubHud = subscribeHudUpdates((patch) => {
      const activeNow = useSessionStore.getState().isActive;
      const nextPatch = { ...patch };
      if (nextPatch.orbState === "listening" && !activeNow) nextPatch.orbState = "idle";
      useSessionStore.setState(nextPatch);
    });
    return () => { sub.remove(); unsubHud(); };
  }, []);

  useEffect(() => {
    if (!isActive) return undefined;
    const interval = setInterval(() => {
      tickTimer();
      const nextPending = getPendingAction();
      setPendingBadge((prev) => (prev?.ts === nextPending?.ts ? prev : nextPending));
    }, 1000);
    return () => clearInterval(interval);
  }, [isActive, tickTimer]);

  useEffect(() => () => { stopSpeaking(); stopChunkRecording(); stopBackgroundSession(); }, []);

  const handleOverlayStop = useCallback(async () => {
    markExplicitEndSession();
    await stopChunkRecording();
    await stopSpeaking();
    await stopBackgroundSession();
    endSession();
  }, [endSession]);

  useOverlaySync({
    isActive,
    appState,
    orbState: isSpeaking ? "speaking" : isThinking ? "thinking" : orbState,
    actionLabel: ephemeralAction,
    screenActive: live.screenActive,
    onStopSession: handleOverlayStop,
  });

  const durationMinutes = Math.round(sessionDuration / 60);
  const errorMessage = localError || assistantError;
  const activeVisualState = isSpeaking
    ? "speaking"
    : isThinking
      ? "speaking"
      : orbState === "alert"
        ? "alert"
        : isAwake && isRecording
          ? "listening"
          : "idle";

  const followupSecs = wakeSnap.state === "FOLLOWUP_WINDOW" && wakeSnap.followupUntilMs > Date.now()
    ? Math.max(1, Math.ceil((wakeSnap.followupUntilMs - Date.now()) / 1000))
    : 0;
  const memSuffix = wakeSnap.settings?.ambientMemoryEnabled ? " · Memory ON" : "";

  const statusPillMeta = isSpeaking
    ? { label: "Speaking…", icon: Volume2, tone: "cyan" }
    : isThinking
      ? { label: "Thinking…", icon: Sparkles, tone: "cyan" }
      : isActive && followupSecs > 0
        ? { label: `Listening · Follow-up (${followupSecs}s)`, icon: Mic, tone: "active" }
        : isActive && isAwake
          ? { label: "Listening…", icon: Mic, tone: "active" }
          : isActive
            ? { label: `Standby · Say "Hey Flow"${memSuffix}`, icon: Mic, tone: "muted" }
            : null;

  const headline = isSpeaking
    ? "SPEAKING"
    : isThinking
      ? "THINKING"
      : orbState === "alert"
        ? "CONFLICT ALERT"
        : isActive && isAwake
          ? "AWAKE · LISTENING"
          : isActive
            ? "AMBIENT STANDBY"
            : "STANDBY";

  const stateColor = isSpeaking || isThinking
    ? isDark ? "#a78bfa" : "#7c3aed"
    : orbState === "alert" ? theme.danger : isActive && isAwake ? theme.accent : theme.textMuted;

  const handleSessionToggle = async () => {
    setLocalError(null);
    if (isActive) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      markExplicitEndSession();
      await stopChunkRecording();
      await stopSpeaking();
      await stopBackgroundSession();
      endSession();
      return;
    }
    const perm = await requestMicPermission();
    setMicPermissionStatus(perm.status);
    if (!perm.granted) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setLocalError(perm.error);
      return;
    }
    await configureAudioMode({ allowsRecording: true, duckOthers: mediaDucking });
    await startBackgroundSession({ companionName: companionName || "Flow" });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    startSession();
  };

  const handleOrbPress = async () => {
    setLocalError(null);
    Haptics.selectionAsync();
    if (orbState === "alert") { setOrbState(isAwake ? "listening" : "idle"); return; }
    if (!isActive) return;
    if (isOfflineOnlySync() && isOfflineLoopActive() && !isSpeaking && !isThinking) {
      if (finishOfflineListeningNow()) return;
    }
    if (isSpeaking) await stopSpeaking();
    wakeNow();
  };

  const handleTestFriend = async () => {
    setLocalError(null);
    setCheckingFriend(true);
    Haptics.selectionAsync();
    const res = await handleAssistantCheck(TEST_UTTERANCE, "friend");
    setCheckingFriend(false);
    if (!res?.ok) setLocalError(res?.error || "Friend check failed.");
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      {isActive ? <KeepAwakeGuard /> : null}
      {!live.isLive ? (
        <>
          <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />

          <View
            style={[
              styles.inner,
              {
                paddingTop: insets.top + (isCompact ? 8 : 14),
                paddingBottom: Math.max(insets.bottom, 12) + 86,
                paddingHorizontal: horizontalPadding,
                maxWidth: contentMaxWidth,
              },
            ]}
          >
            <View style={styles.topRow}>
              <View style={styles.pillGroup}>
                <StatusPill
                  icon={Headphones}
                  label={audioInputSource === "buds" ? "Buds" : audioInputSource === "wired" ? "Wired" : "Phone"}
                  tone={audioInputSource !== "phone" ? "active" : "muted"}
                  onPress={() => { Haptics.selectionAsync(); toggleEarbuds(); }}
                />
                <StatusPill icon={Mic} label={isRecording ? "Loop On" : "Ready"} tone={isRecording ? "active" : "muted"} />
              </View>
              <Pressable
                onPress={() => { Haptics.selectionAsync(); toggleTheme(); }}
                accessibilityRole="button"
                style={[styles.themeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                {isDark ? <Sun size={15} color={theme.warning} /> : <Moon size={15} color={theme.accent} />}
              </Pressable>
            </View>

            <View style={styles.centerZone}>
              <Text style={[styles.brand, { color: theme.text }]}>
                {String(companionName || "FLOWOS").toUpperCase()}
              </Text>
              <Text style={[styles.stateText, { color: stateColor }]}>{headline}</Text>

              <OrbVisualizer orbState={activeVisualState} size={orbSize} isDark={isDark} onPress={handleOrbPress} />

              <View style={styles.voiceStatusRow}>
                {statusPillMeta ? (
                  <StatusPill icon={statusPillMeta.icon} label={statusPillMeta.label} tone={statusPillMeta.tone} />
                ) : null}
                <LocalEnginePill />
              </View>

              <Text style={[styles.timerText, { color: theme.text, fontSize: isCompact ? 36 : 44 }]}>
                {formatTimer(timeRemaining)}
              </Text>
              <SessionOverlayBadges
                isActive={isActive}
                sessionDuration={sessionDuration}
                timeRemaining={timeRemaining}
                ephemeralAction={ephemeralAction}
                pendingAction={pendingBadge}
                onConfirmPending={async () => {
                  Haptics.selectionAsync();
                  await executeDeviceAction({ type: "CONFIRM_ACTION", payload: {} });
                  setPendingBadge(getPendingAction());
                }}
                onDismissPending={() => { clearPendingAction(); setPendingBadge(null); }}
                onStopAction={handleOverlayStop}
              />

              {errorMessage ? (
                <Text style={[styles.errorText, { color: theme.warning }]} numberOfLines={2}>
                  {errorMessage}
                </Text>
              ) : (
                <Text style={[styles.hintText, { color: theme.textMuted }]}>
                  {isActive
                    ? 'Say "Hi Flow" or tap orb to wake instantly'
                    : "Start a hands-free ambient voice session"}
                </Text>
              )}
            </View>

            <View style={styles.controls}>
              <Pressable
                onPress={handleSessionToggle}
                style={({ pressed }) => [
                  styles.primaryButton,
                  isActive
                    ? { backgroundColor: theme.dangerSoft, borderWidth: 1, borderColor: theme.dangerBorder }
                    : { backgroundColor: theme.accent },
                  pressed && styles.pressed,
                ]}
              >
                {isActive ? <Square size={16} color={theme.dangerText} fill={theme.dangerText} /> : <Play size={16} color={theme.accentText} fill={theme.accentText} />}
                <Text style={[styles.primaryText, { color: isActive ? theme.dangerText : theme.accentText }]}>
                  {isActive ? "End Session" : `Start ${durationMinutes}m Session`}
                </Text>
              </Pressable>

              <LiveStreamControls
                screenActive={live.screenActive}
                camActive={live.camActive}
                facing={live.facing}
                onToggleScreen={live.toggleScreen}
                onToggleCamera={live.toggleCamera}
              />

              <View style={styles.secondaryRow}>
                <Pressable
                  onPress={() => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); simulateAlert(); }}
                  style={[styles.chipBtn, { backgroundColor: theme.warningSoft, borderColor: theme.warningBorder }]}
                >
                  <AlertTriangle size={13} color={theme.warning} />
                  <Text style={[styles.chipText, { color: theme.warning }]}>Simulate Alert</Text>
                </Pressable>

                <Pressable
                  onPress={handleTestFriend}
                  disabled={checkingFriend}
                  style={[styles.chipBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
                >
                  {checkingFriend ? <ActivityIndicator size="small" color={theme.accent} /> : <Volume2 size={13} color={theme.accent} />}
                  <Text style={[styles.chipText, { color: theme.accent }]}>Test Friend</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </>
      ) : null}

      <FileJarvisHud />

      <GeminiLiveOverlay
        visible={live.isLive}
        screenActive={live.screenActive}
        camActive={live.camActive}
        facing={live.facing}
        camError={live.camError}
        orbState={activeVisualState}
        captionText={ephemeralAction || ""}
        isMuted={micMuted}
        onToggleMute={() => setMicMuted((v) => !v)}
        onWake={handleOrbPress}
        onToggleCamera={live.toggleCamera}
        onToggleScreen={live.toggleScreen}
        onFlipCamera={live.flipCamera}
        onStopAll={live.stopAll}
        onSimulateAlert={simulateAlert}
        onTestFriend={handleTestFriend}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  inner: { flex: 1, width: "100%", justifyContent: "space-between" },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pillGroup: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  themeBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  centerZone: { alignItems: "center", justifyContent: "center", gap: 6 },
  brand: { fontSize: 13, fontWeight: "700", letterSpacing: 4 },
  stateText: { fontSize: 11, fontWeight: "700", letterSpacing: 2.2, marginBottom: 2 },
  voiceStatusRow: { flexDirection: "row", gap: 8, minHeight: 32, alignItems: "center", justifyContent: "center" },
  timerText: { fontWeight: "700", letterSpacing: 1.5, fontVariant: ["tabular-nums"] },
  hintText: { fontSize: 12, fontWeight: "500", textAlign: "center" },
  errorText: { fontSize: 12, fontWeight: "600", textAlign: "center", paddingHorizontal: 12 },
  controls: { width: "100%", alignItems: "center", gap: 12 },
  primaryButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, width: "88%", maxWidth: 340, paddingVertical: 15, borderRadius: 999 },
  primaryText: { fontSize: 15, fontWeight: "700" },
  secondaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 10 },
  chipBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "600" },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
});
