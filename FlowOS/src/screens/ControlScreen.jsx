import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Bell, Bluetooth, Calendar, Fingerprint, Mic, Moon, Sun, Volume2 } from "lucide-react-native";

import { useSessionStore } from "../store/useSessionStore";
import { useAuthStore } from "../store/useAuthStore";
import { useAppTheme } from "../store/useThemeStore";
import { useResponsive } from "../utils/responsive";

const DURATION_OPTIONS = [15, 30, 45];

const PERMISSIONS = [
  { key: "mic", label: "Microphone", status: "Granted", icon: Mic, ok: true },
  { key: "bt", label: "Bluetooth Audio", status: "Ready", icon: Bluetooth, ok: true },
  { key: "cal", label: "Calendar Access", status: "Granted", icon: Calendar, ok: true },
  { key: "notif", label: "Notifications", status: "Pending", icon: Bell, ok: false },
];

export default function ControlScreen({ onOpenProfile }) {
  const { theme, isDark, toggleTheme } = useAppTheme();
  const user = useAuthStore((s) => s.user);
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const sessionDuration = useSessionStore((s) => s.sessionDuration);
  const setSessionDuration = useSessionStore((s) => s.setSessionDuration);
  const mediaDucking = useSessionStore((s) => s.mediaDucking);
  const toggleMediaDucking = useSessionStore((s) => s.toggleMediaDucking);

  const selectedMinutes = Math.round(sessionDuration / 60);

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.inner,
          {
            paddingTop: insets.top + 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.title, { color: theme.text }]}>Control</Text>
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>
          Audio, voiceprint, appearance & permissions
        </Text>

        {/* Account / Profile link card */}
        {onOpenProfile ? (
          <Pressable
            onPress={() => { Haptics.selectionAsync(); onOpenProfile(); }}
            style={[styles.card, styles.voiceCard, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: 12 }]}
          >
            <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}>
              <Text style={{ color: theme.accent, fontWeight: "700", fontSize: 16 }}>
                {(user?.name || "U").slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <View style={styles.flexOne}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>{user?.name || "Account"}</Text>
              <Text style={[styles.cardDesc, { color: theme.textMuted }]} numberOfLines={1}>{user?.email || "Manage profile & avatar"}</Text>
            </View>
            <Text style={{ color: theme.accent, fontSize: 12, fontWeight: "700" }}>Edit →</Text>
          </Pressable>
        ) : null}

        {/* Voiceprint setup card */}
        <View
          style={[
            styles.card,
            styles.voiceCard,
            { backgroundColor: theme.surface, borderColor: theme.borderStrong },
          ]}
        >
          <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}>
            <Fingerprint size={22} color={theme.accent} />
          </View>
          <View style={styles.flexOne}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Owner Voiceprint
            </Text>
            <Text style={[styles.cardDesc, { color: theme.textMuted }]}>
              Distinguishes your voice from background speakers.
            </Text>
          </View>
          <Pressable
            onPress={() => Haptics.selectionAsync()}
            style={[styles.setupBtn, { backgroundColor: theme.accent }]}
          >
            <Text style={[styles.setupBtnText, { color: theme.accentText }]}>
              Calibrate
            </Text>
          </Pressable>
        </View>

        {/* Session Duration */}
        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
          SESSION DURATION
        </Text>
        <View
          style={[
            styles.card,
            styles.durationRow,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          {DURATION_OPTIONS.map((mins) => {
            const active = selectedMinutes === mins;
            return (
              <Pressable
                key={mins}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSessionDuration(mins);
                }}
                style={[
                  styles.durationPill,
                  {
                    backgroundColor: active ? theme.accent : theme.surfaceSoft,
                    borderColor: active ? theme.accent : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.durationText,
                    { color: active ? theme.accentText : theme.text },
                  ]}
                >
                  {mins}m
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Preferences */}
        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
          PREFERENCES
        </Text>
        <View style={[styles.card, styles.groupedCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.settingRow}>
            <View style={styles.rowLeft}>
              <Volume2 size={18} color={theme.accent} />
              <View>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Media Ducking</Text>
                <Text style={[styles.rowSub, { color: theme.textMuted }]}>Lower music volume during AI whispers</Text>
              </View>
            </View>
            <Switch value={mediaDucking} onValueChange={() => { Haptics.selectionAsync(); toggleMediaDucking(); }} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#ffffff" />
          </View>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <View style={styles.settingRow}>
            <View style={styles.rowLeft}>
              {isDark ? <Moon size={18} color={theme.warning} /> : <Sun size={18} color={theme.warning} />}
              <View>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Appearance</Text>
                <Text style={[styles.rowSub, { color: theme.textMuted }]}>{isDark ? "Dark mode active" : "Light mode active"}</Text>
              </View>
            </View>
            <Switch value={isDark} onValueChange={() => { Haptics.selectionAsync(); toggleTheme(); }} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#ffffff" />
          </View>
        </View>

        {/* Permissions */}
        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
          PERMISSIONS
        </Text>
        <View
          style={[
            styles.card,
            styles.groupedCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          {PERMISSIONS.map((perm, idx) => {
            const Icon = perm.icon;
            return (
              <View key={perm.key}>
                {idx > 0 ? (
                  <View style={[styles.divider, { backgroundColor: theme.border }]} />
                ) : null}
                <View style={styles.settingRow}>
                  <View style={styles.rowLeft}>
                    <Icon size={17} color={theme.textSecondary} />
                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                      {perm.label}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.permBadge,
                      { color: perm.ok ? theme.success : theme.warning },
                    ]}
                  >
                    ● {perm.status}
                  </Text>
                </View>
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
  scroll: { flex: 1 },
  inner: { width: "100%", alignSelf: "center" },
  title: { fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { fontSize: 13, fontWeight: "500", marginTop: 2, marginBottom: 18 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.5,
    marginTop: 18,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: { borderRadius: 18, borderWidth: 1, padding: 14 },
  voiceCard: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  flexOne: { flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  cardDesc: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  setupBtn: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999 },
  setupBtnText: { fontSize: 12, fontWeight: "700" },
  durationRow: { flexDirection: "row", gap: 10 },
  durationPill: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  durationText: { fontSize: 14, fontWeight: "700" },
  groupedCard: { paddingVertical: 6 },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    gap: 10,
  },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  rowSub: { fontSize: 11, marginTop: 1 },
  divider: { height: 1, width: "100%" },
  permBadge: { fontSize: 12, fontWeight: "600" },
});
