import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Bell, Bluetooth, Calendar, Check, ChevronRight, Database, Fingerprint, Mic, Moon, PhoneCall, ShieldCheck, Sparkles, Sun, Target, User, Volume2, WifiOff } from "lucide-react-native";

import { useSessionStore } from "../../store/useSessionStore";
import { useAuthStore } from "../../store/useAuthStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";
import { CHARACTERS, DEFAULT_CHARACTER_ID } from "../../avatar/characters";
import { fetchMemoryStats } from "../../services/ai/apiClient";
import { isEnabled as isAccessibilityEnabled, openAccessibilitySettings } from "../../services/native/system/accessibility/accessibilityService";
import CapabilitiesChecklistCard from "../../components/settings/CapabilitiesChecklistCard";
import { getLocalSherpaVoiceReadiness, releaseLocalSherpaIfUnused } from "../../services/offline/hybrid/hybridSherpaSpeaker";
import { pushHybridWakeConfig } from "../../hooks/voice/ambientOutcomeAudio";
import { isOfflineOnlySync } from "../../services/offline/core/offlineModeStore";
import PersonalizeFlowScreen from "../auth/PersonalizeFlowScreen";
import MemoryStorageScreen from "./MemoryStorageScreen";
import OfflineModelCard from "../../components/settings/OfflineModelCard";
import LocalAiSettingsScreen from "../../components/settings/localAi/LocalAiSettingsScreen";
import PalmShareSettingsScreen from "../../components/settings/palmshare/PalmShareSettingsScreen";
import FocusMateScreen from "../../components/settings/focusmate/FocusMateScreen";
import AvatarCustomizationScreen from "../../components/settings/avatar/AvatarCustomizationScreen";
import CallingAgentSettingsScreen from "../../components/settings/calling/CallingAgentSettingsScreen";
import DevDiagnosticsScreen from "../../components/settings/dev/DevDiagnosticsScreen";

const DURATION_OPTIONS = [15, 30, 45];
const formatBytes = (b = 0) => (b / 1024 >= 1024 ? `${(b / 1048576).toFixed(2)} MB` : `${(b / 1024).toFixed(1)} KB`);

export default function ControlScreen({ onOpenProfile, onOpenAvatar }) {
  const { theme, isDark, toggleTheme } = useAppTheme();
  const user = useAuthStore((s) => s.user);
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const sessionDuration = useSessionStore((s) => s.sessionDuration);
  const setSessionDuration = useSessionStore((s) => s.setSessionDuration);
  const mediaDucking = useSessionStore((s) => s.mediaDucking);
  const toggleMediaDucking = useSessionStore((s) => s.toggleMediaDucking);
  const selectedCharacterId = useSessionStore((s) => s.selectedCharacterId) || DEFAULT_CHARACTER_ID;
  const setSelectedCharacterId = useSessionStore((s) => s.setSelectedCharacterId);
  const focusMateEnabled = useSessionStore((s) => Boolean(s.focusMateEnabled));
  const palmShareEnabled = useSessionStore((s) => Boolean(s.palmShareEnabled));
  const avatarEnabled = useSessionStore((s) => Boolean(s.avatarEnabled));
  const avatarPrefs = useSessionStore((s) => s.avatarPrefs) || {};
  const voiceOutputMode = useSessionStore((s) => s.voiceOutputMode || "cloud_neural");
  const setVoiceOutputMode = useSessionStore((s) => s.setVoiceOutputMode);
  const isDeveloper = useSessionStore((s) => Boolean(s.isDeveloper));

  const [subScreen, setSubScreen] = useState(null); // null | "personalize" | "storage" | "voice" | "automation"
  const [storageSubtitle, setStorageSubtitle] = useState("Tap to view usage");
  const [accessEnabled, setAccessEnabled] = useState(false);
  const [sherpaReady, setSherpaReady] = useState({ ready: false, voiceLabel: "", isEnglishOnly: false });

  const refreshMeta = () => {
    fetchMemoryStats()
      .then((res) => setStorageSubtitle(`${formatBytes(res.usedBytes)} / ${formatBytes(res.limitBytes)} used`))
      .catch(() => {});
    isAccessibilityEnabled().then(setAccessEnabled).catch(() => {});
    getLocalSherpaVoiceReadiness().then(setSherpaReady).catch(() => {});
  };

  useEffect(() => {
    if (subScreen === null) refreshMeta();
  }, [subScreen]);

  if (subScreen === "personalize") {
    return <PersonalizeFlowScreen onBack={() => setSubScreen(null)} onComplete={() => setSubScreen(null)} />;
  }

  if (subScreen === "storage") {
    return <MemoryStorageScreen onBack={() => setSubScreen(null)} onEditPersonalization={() => setSubScreen("personalize")} />;
  }

  if (subScreen === "local_ai") {
    return <LocalAiSettingsScreen onBack={() => setSubScreen(null)} />;
  }

  if (subScreen === "palmshare") {
    return <PalmShareSettingsScreen onBack={() => setSubScreen(null)} />;
  }

  if (subScreen === "focusmate") {
    return <FocusMateScreen onBack={() => setSubScreen(null)} />;
  }

  if (subScreen === "avatar") {
    return <AvatarCustomizationScreen onBack={() => setSubScreen(null)} onOpenAvatar={onOpenAvatar} />;
  }

  if (subScreen === "calling") {
    return <CallingAgentSettingsScreen onBack={() => setSubScreen(null)} />;
  }

  if (subScreen === "dev" && isDeveloper) {
    return <DevDiagnosticsScreen onBack={() => setSubScreen(null)} />;
  }

  const renderBackHeader = (title) => (
    <View style={styles.subHeader}>
      <Pressable onPress={() => setSubScreen(null)} style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <ArrowLeft size={18} color={theme.text} />
      </Pressable>
      <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
    </View>
  );

  if (subScreen === "voice") {
    const selectedMinutes = Math.round(sessionDuration / 60);
    return (
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
        <ScrollView contentContainerStyle={[styles.inner, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 12) + 96, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]}>
          {renderBackHeader("Voice & Audio")}
          <View style={[styles.card, styles.voiceCard, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
            <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}><Fingerprint size={20} color={theme.accent} /></View>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Owner Voiceprint</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>Distinguishes your voice from background chatter</Text>
            </View>
          </View>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>REPLY VOICE SOURCE</Text>
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 8 }]}>
            <View style={styles.durationRow}>
              {[
                { key: "cloud_neural", label: "Cloud AI Voice" },
                { key: "local_sherpa", label: "On-Device Voice" },
              ].map((opt) => {
                const active = voiceOutputMode === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => {
                      if (opt.key === "local_sherpa" && !sherpaReady.ready) { setSubScreen("local_ai"); return; }
                      Haptics.selectionAsync();
                      setVoiceOutputMode(opt.key);
                      if (opt.key === "cloud_neural") releaseLocalSherpaIfUnused({ isOfflineMode: isOfflineOnlySync() }).catch(() => {});
                      pushHybridWakeConfig().catch(() => {});
                    }}
                    style={[styles.durationPill, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
                  >
                    <Text style={[styles.durationText, { color: active ? theme.accentText : theme.text }]}>{opt.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              {voiceOutputMode === "local_sherpa" && sherpaReady.ready
                ? `Ready · ${sherpaReady.voiceLabel}${sherpaReady.isEnglishOnly ? " (English)" : " (Multilingual)"}`
                : sherpaReady.ready
                  ? "Default · Cloud AI Hinglish & English (switch to On-Device Voice to save data)."
                  : "No local voice downloaded — tap On-Device Voice to open Offline AI → Voice."}
            </Text>
          </View>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>SESSION DURATION</Text>
          <View style={[styles.card, styles.durationRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {DURATION_OPTIONS.map((mins) => {
              const active = selectedMinutes === mins;
              return (
                <Pressable key={mins} onPress={() => { Haptics.selectionAsync(); setSessionDuration(mins); }} style={[styles.durationPill, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}>
                  <Text style={[styles.durationText, { color: active ? theme.accentText : theme.text }]}>{mins}m</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>PREFERENCES</Text>
          <View style={[styles.card, styles.groupedCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.settingRow}>
              <View style={styles.rowLeft}><Volume2 size={18} color={theme.accent} /><View><Text style={[styles.rowTitle, { color: theme.text }]}>Media Ducking</Text><Text style={[styles.rowSub, { color: theme.textMuted }]}>Lower music during AI whispers</Text></View></View>
              <Switch value={mediaDucking} onValueChange={() => { Haptics.selectionAsync(); toggleMediaDucking(); }} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#ffffff" />
            </View>
            <View style={[styles.divider, { backgroundColor: theme.border }]} />
            <View style={styles.settingRow}>
              <View style={styles.rowLeft}>{isDark ? <Moon size={18} color={theme.warning} /> : <Sun size={18} color={theme.warning} />}<View><Text style={[styles.rowTitle, { color: theme.text }]}>Appearance</Text><Text style={[styles.rowSub, { color: theme.textMuted }]}>{isDark ? "Dark mode active" : "Light mode active"}</Text></View></View>
              <Switch value={isDark} onValueChange={() => { Haptics.selectionAsync(); toggleTheme(); }} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#ffffff" />
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  if (subScreen === "automation") {
    return (
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
        <ScrollView contentContainerStyle={[styles.inner, { paddingTop: Math.max(insets.top, 28) + 14, paddingBottom: Math.max(insets.bottom, 12) + 96, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]}>
          {renderBackHeader("Automation & Permissions")}
          <CapabilitiesChecklistCard accessEnabled={accessEnabled} />
        </ScrollView>
      </View>
    );
  }

  const menuRows = [
    { key: "local_ai", icon: Sparkles, color: "#10b981", title: "Offline AI", sub: "On-device models, local voice & speed tuning", onPress: () => setSubScreen("local_ai") },
    { key: "calling", icon: PhoneCall, color: "#34d399", title: "AI Calling Agent", sub: "Smart call attendance, intro & summaries", onPress: () => setSubScreen("calling") },
    { key: "avatar", icon: Sparkles, color: "#f472b6", title: "Avatar Customization", sub: avatarEnabled ? `Active · ${(avatarPrefs.flirtyLevel || "subtle")} vibe` : "Parked (Lean Core) — tap to customize", onPress: () => setSubScreen("avatar") },
    { key: "palmshare", icon: WifiOff, color: "#38bdf8", title: "PalmShare", sub: palmShareEnabled ? "Offline P2P file share · Active" : "Parked (Lean Core) — tap to configure", onPress: () => setSubScreen("palmshare") },
    { key: "focusmate", icon: Target, color: "#f59e0b", title: "FocusMate AI", sub: focusMateEnabled ? "Proactive focus coach · Active" : "Parked (Lean Core) — tap to configure", onPress: () => setSubScreen("focusmate") },
    { key: "personalize", icon: Sparkles, color: theme.accent, title: "Personalize FlowOS", sub: "Tone, depth, interests & quiet hours", onPress: () => setSubScreen("personalize") },
    { key: "storage", icon: Database, color: "#10b981", title: "Memory & Storage", sub: storageSubtitle, onPress: () => setSubScreen("storage") },
    { key: "voice", icon: Volume2, color: "#a78bfa", title: "Voice & Audio", sub: "Voiceprint, duration, ducking & theme", onPress: () => setSubScreen("voice") },
    { key: "automation", icon: ShieldCheck, color: theme.warning, title: "Automation & Permissions", sub: accessEnabled ? "Accessibility enabled" : "Enable Accessibility & check perms", onPress: () => setSubScreen("automation") },
    ...(isDeveloper ? [{ key: "dev", icon: Sparkles, color: "#38bdf8", title: "Developer Diagnostics", sub: "Live logs, runtime info & health checks", onPress: () => setSubScreen("dev") }] : []),
    { key: "account", icon: User, color: "#38bdf8", title: "Account & Sync", sub: user?.email || "Manage profile & logout", onPress: () => onOpenProfile?.() },
  ];

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView contentContainerStyle={[styles.inner, { paddingTop: Math.max(insets.top, 28) + 14, paddingBottom: Math.max(insets.bottom, 12) + 96, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]} showsVerticalScrollIndicator={false}>
        <Text style={[styles.title, { color: theme.text }]}>Settings</Text>
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>Personalize, memory, audio & account</Text>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>CHARACTER COMPANION</Text>
        <View style={styles.characterGrid}>
          {CHARACTERS.map((char) => {
            const isSelected = char.id === selectedCharacterId;
            return (
              <Pressable
                key={char.id}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSelectedCharacterId(char.id);
                }}
                style={({ pressed }) => [
                  styles.characterCard,
                  {
                    backgroundColor: theme.surface,
                    borderColor: isSelected ? char.accentColor : theme.border,
                  },
                  isSelected && styles.characterCardSelected,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={styles.characterTopRow}>
                  <View
                    style={[
                      styles.characterPreview,
                      {
                        backgroundColor: `${char.accentColor}20`,
                        borderColor: `${char.accentColor}55`,
                      },
                    ]}
                  >
                    <Sparkles size={20} color={char.accentColor} />
                  </View>
                  {isSelected ? (
                    <View style={[styles.activeBadge, { backgroundColor: `${char.accentColor}22`, borderColor: `${char.accentColor}66` }]}>
                      <Check size={11} color={char.accentColor} strokeWidth={2.8} />
                      <Text style={[styles.activeBadgeText, { color: char.accentColor }]}>Active</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.characterName, { color: theme.text }]}>{char.name}</Text>
                <Text style={[styles.characterSub, { color: theme.textMuted }]} numberOfLines={1}>
                  {char.subtitle}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>OFFLINE MODEL</Text>
        <OfflineModelCard />

        <View style={[styles.card, styles.groupedCard, styles.menuMarginTop, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {menuRows.map((row, idx) => {
            const Icon = row.icon;
            return (
              <View key={row.key}>
                {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
                <Pressable onPress={() => { Haptics.selectionAsync(); row.onPress(); }} style={({ pressed }) => [styles.menuRow, pressed && { opacity: 0.7 }]}>
                  <View style={[styles.iconBadge, { backgroundColor: theme.surfaceSoft }]}><Icon size={18} color={row.color} /></View>
                  <View style={styles.flexOne}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{row.title}</Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>{row.sub}</Text>
                  </View>
                  <ChevronRight size={18} color={theme.textMuted} />
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center" },
  subHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { fontSize: 13, fontWeight: "500", marginTop: 2, marginBottom: 18 },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.5, marginTop: 22, marginBottom: 10, marginLeft: 4 },
  card: { borderRadius: 18, borderWidth: 1, padding: 14 },
  voiceCard: { flexDirection: "row", alignItems: "center", gap: 12 },
  groupedCard: { paddingVertical: 6 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  settingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10, gap: 10 },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  iconBadge: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowSub: { fontSize: 12, marginTop: 1 },
  durationRow: { flexDirection: "row", gap: 10 },
  durationPill: { flex: 1, paddingVertical: 11, borderRadius: 12, borderWidth: 1, alignItems: "center" },
  durationText: { fontSize: 14, fontWeight: "700" },
  divider: { height: 1, width: "100%" },
  permBadge: { fontSize: 12, fontWeight: "600" },
  characterGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  characterCard: { width: "48%", flexGrow: 1, borderRadius: 18, borderWidth: 1.5, padding: 14 },
  characterCardSelected: { shadowColor: "#38bdf8", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.16, shadowRadius: 14, elevation: 4 },
  characterTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  characterPreview: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  activeBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  activeBadgeText: { fontSize: 11, fontWeight: "700" },
  characterName: { fontSize: 15, fontWeight: "700" },
  characterSub: { fontSize: 12, marginTop: 2 },
  menuMarginTop: { marginTop: 18 },
});
