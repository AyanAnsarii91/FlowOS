import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Bell, Bluetooth, Calendar, ChevronRight, Database, Fingerprint, Mic, Moon, ShieldCheck, Sparkles, Sun, User, Volume2 } from "lucide-react-native";

import { useSessionStore } from "../store/useSessionStore";
import { useAuthStore } from "../store/useAuthStore";
import { useAppTheme } from "../store/useThemeStore";
import { useResponsive } from "../utils/responsive";
import { fetchMemoryStats } from "../services/ai/apiClient";
import { isEnabled as isAccessibilityEnabled, openAccessibilitySettings } from "../services/native/accessibilityService";
import PersonalizeFlowScreen from "./PersonalizeFlowScreen";
import MemoryStorageScreen from "./MemoryStorageScreen";

const DURATION_OPTIONS = [15, 30, 45];
const formatBytes = (b = 0) => (b / 1024 >= 1024 ? `${(b / 1048576).toFixed(2)} MB` : `${(b / 1024).toFixed(1)} KB`);

export default function ControlScreen({ onOpenProfile }) {
  const { theme, isDark, toggleTheme } = useAppTheme();
  const user = useAuthStore((s) => s.user);
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const sessionDuration = useSessionStore((s) => s.sessionDuration);
  const setSessionDuration = useSessionStore((s) => s.setSessionDuration);
  const mediaDucking = useSessionStore((s) => s.mediaDucking);
  const toggleMediaDucking = useSessionStore((s) => s.toggleMediaDucking);

  const [subScreen, setSubScreen] = useState(null); // null | "personalize" | "storage" | "voice" | "automation"
  const [storageSubtitle, setStorageSubtitle] = useState("Tap to view usage");
  const [accessEnabled, setAccessEnabled] = useState(false);

  const refreshMeta = () => {
    fetchMemoryStats()
      .then((res) => setStorageSubtitle(`${formatBytes(res.usedBytes)} / ${formatBytes(res.limitBytes)} used`))
      .catch(() => {});
    isAccessibilityEnabled().then(setAccessEnabled).catch(() => {});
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
    const perms = [
      { key: "mic", label: "Microphone", status: "Active", icon: Mic, ok: true },
      { key: "bt", label: "Bluetooth Audio", status: "Ready", icon: Bluetooth, ok: true },
      { key: "cal", label: "Calendar Access", status: "Ready", icon: Calendar, ok: true },
      { key: "notif", label: "Notifications", status: "Active", icon: Bell, ok: true },
    ];
    return (
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
        <ScrollView contentContainerStyle={[styles.inner, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 12) + 96, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]}>
          {renderBackHeader("Automation & Permissions")}
          <Pressable onPress={() => { Haptics.selectionAsync(); openAccessibilitySettings(); }} style={[styles.card, styles.voiceCard, { backgroundColor: theme.surface, borderColor: accessEnabled ? theme.success : theme.warningBorder }]}>
            <View style={[styles.iconBadge, { backgroundColor: accessEnabled ? "rgba(16,185,129,0.14)" : theme.warningSoft }]}>
              <ShieldCheck size={20} color={accessEnabled ? theme.success : theme.warning} />
            </View>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Accessibility Service</Text>
              <Text style={[styles.rowSub, { color: accessEnabled ? theme.success : theme.warning }]}>
                {accessEnabled ? "Enabled — automation ready" : "Disabled — tap to enable"}
              </Text>
            </View>
            <ChevronRight size={18} color={theme.textMuted} />
          </Pressable>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>SYSTEM PERMISSIONS</Text>
          <View style={[styles.card, styles.groupedCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {perms.map((p, idx) => {
              const Icon = p.icon;
              return (
                <View key={p.key}>
                  {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
                  <View style={styles.settingRow}>
                    <View style={styles.rowLeft}><Icon size={17} color={theme.textSecondary} /><Text style={[styles.rowTitle, { color: theme.text }]}>{p.label}</Text></View>
                    <Text style={[styles.permBadge, { color: p.ok ? theme.success : theme.warning }]}>● {p.status}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  }

  const menuRows = [
    { key: "personalize", icon: Sparkles, color: theme.accent, title: "Personalize FlowOS", sub: "18-step quiz for tone, vibe & goals", onPress: () => setSubScreen("personalize") },
    { key: "storage", icon: Database, color: "#10b981", title: "Memory & Storage", sub: storageSubtitle, onPress: () => setSubScreen("storage") },
    { key: "voice", icon: Volume2, color: "#a78bfa", title: "Voice & Audio", sub: "Voiceprint, duration, ducking & theme", onPress: () => setSubScreen("voice") },
    { key: "automation", icon: ShieldCheck, color: theme.warning, title: "Automation & Permissions", sub: accessEnabled ? "Accessibility enabled" : "Enable Accessibility & check perms", onPress: () => setSubScreen("automation") },
    { key: "account", icon: User, color: "#38bdf8", title: "Account & Sync", sub: user?.email || "Manage profile & logout", onPress: () => onOpenProfile?.() },
  ];

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView contentContainerStyle={[styles.inner, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 12) + 96, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]} showsVerticalScrollIndicator={false}>
        <Text style={[styles.title, { color: theme.text }]}>Settings</Text>
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>Personalize, memory, audio & account</Text>

        <View style={[styles.card, styles.groupedCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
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
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.5, marginTop: 18, marginBottom: 8, marginLeft: 4 },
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
});
