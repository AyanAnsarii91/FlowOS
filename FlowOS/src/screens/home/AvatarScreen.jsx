import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Mic, MicOff, RotateCcw, Sparkles, Volume2 } from "lucide-react-native";

import AvatarView from "../../avatar/AvatarView";
import { getCharacterById } from "../../avatar/characters";
import EmotesModal from "../../components/settings/avatar/EmotesModal";
import { useSessionStore } from "../../store/useSessionStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";
import { configureAudioMode, requestMicPermission, stopChunkRecording } from "../../services/audio/audioService";
import { stopSpeaking } from "../../services/audio/speechService";
import { startBackgroundSession, stopBackgroundSession } from "../../services/session/backgroundSessionService";

export default function AvatarScreen({ isTabActive = true }) {
  const avatarRef = useRef(null);
  const [emotesOpen, setEmotesOpen] = useState(false);

  useEffect(() => {
    avatarRef.current?.setCameraPreviewMode(emotesOpen && isTabActive);
  }, [emotesOpen, isTabActive]);

  useEffect(() => {
    avatarRef.current?.setRenderPaused(!isTabActive);
  }, [isTabActive]);
  const insets = useSafeAreaInsets();
  const { isDark } = useAppTheme();
  const { horizontalPadding } = useResponsive();

  const isActive = useSessionStore((s) => s.isActive);
  const isSpeaking = useSessionStore((s) => s.isSpeaking);
  const isThinking = useSessionStore((s) => s.isThinking);
  const isAwake = useSessionStore((s) => s.isAwake);
  const mediaDucking = useSessionStore((s) => s.mediaDucking);
  const companionName = useSessionStore((s) => s.companionName);
  const selectedCharacterId = useSessionStore((s) => s.selectedCharacterId);
  const character = getCharacterById(selectedCharacterId);
  const startSession = useSessionStore((s) => s.startSession);
  const endSession = useSessionStore((s) => s.endSession);
  const setMicPermissionStatus = useSessionStore((s) => s.setMicPermissionStatus);

  const bgColor = isDark ? "#0d1117" : "#eef2f7";
  const surfaceColor = isDark ? "rgba(22, 27, 34, 0.84)" : "rgba(255, 255, 255, 0.86)";
  const borderColor = isDark ? "rgba(148, 163, 184, 0.18)" : "rgba(15, 23, 42, 0.12)";
  const textColor = isDark ? "#f1f5f9" : "#0f172a";

  const statusMeta = isSpeaking
    ? { label: "Speaking", color: "#a78bfa", icon: Volume2 }
    : isThinking
      ? { label: "Thinking", color: "#38bdf8", icon: Sparkles }
      : isActive && isAwake
        ? { label: "Listening", color: "#34d399", icon: Mic }
        : isActive
          ? { label: "Standby", color: "#38bdf8", icon: Mic }
          : { label: "Muted", color: "#94a3b8", icon: MicOff };

  const StatusIcon = statusMeta.icon;

  const handleToggleListen = async () => {
    if (isActive) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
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
      return;
    }
    await configureAudioMode({ allowsRecording: true, duckOthers: mediaDucking });
    await startBackgroundSession({ companionName: companionName || "Megumi" });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    startSession();
  };

  const handleResetCamera = () => {
    Haptics.selectionAsync();
    avatarRef.current?.resetCamera();
  };

  return (
    <View style={[styles.root, { backgroundColor: bgColor }]}>
      <AvatarView ref={avatarRef} bgColor={bgColor} />

      {/* Top minimal overlay header */}
      <View
        pointerEvents="box-none"
        style={[styles.topOverlay, { top: insets.top + 10, paddingHorizontal: horizontalPadding }]}
      >
        <View style={[styles.statusPill, { backgroundColor: surfaceColor, borderColor }]}>
          <View style={[styles.dot, { backgroundColor: statusMeta.color }]} />
          <StatusIcon size={13} color={statusMeta.color} />
          <Text style={[styles.statusLabel, { color: textColor }]}>
            {character.name} · {statusMeta.label}
          </Text>
        </View>

        <Pressable
          onPress={handleResetCamera}
          style={[styles.iconBtn, { backgroundColor: surfaceColor, borderColor }]}
          accessibilityRole="button"
          accessibilityLabel="Reset avatar camera"
        >
          <RotateCcw size={16} color={textColor} />
        </Pressable>
      </View>

      {/* Bottom floating control above tab bar */}
      <View
        pointerEvents="box-none"
        style={[styles.bottomOverlay, { bottom: Math.max(insets.bottom, 12) + 78 }]}
      >
        <Pressable
          onPress={handleToggleListen}
          style={({ pressed }) => [
            styles.listenBtn,
            isActive
              ? { backgroundColor: "rgba(239, 68, 68, 0.2)", borderColor: "rgba(248, 113, 113, 0.5)" }
              : { backgroundColor: "#38bdf8", borderColor: "#38bdf8" },
            pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
          ]}
        >
          {isActive ? (
            <MicOff size={16} color="#fecaca" />
          ) : (
            <Mic size={16} color="#041018" />
          )}
          <Text style={[styles.listenText, { color: isActive ? "#fecaca" : "#041018" }]}>
            {isActive ? "Mute Session" : "Listen Live"}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            setEmotesOpen(true);
          }}
          style={({ pressed }) => [
            styles.emotesBtn,
            { backgroundColor: surfaceColor, borderColor },
            pressed && { opacity: 0.82 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Open avatar emotes"
        >
          <Sparkles size={15} color="#f472b6" />
          <Text style={[styles.emotesText, { color: textColor }]}>Emotes</Text>
        </Pressable>
      </View>

      <EmotesModal
        visible={emotesOpen}
        onClose={() => setEmotesOpen(false)}
        onPlayEmote={(id, opts) => {
          avatarRef.current?.playEmote(id, opts);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0.3 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  emotesBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  emotesText: { fontSize: 13, fontWeight: "700" },
  listenBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  listenText: { fontSize: 14, fontWeight: "700" },
});
