import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Cloud, MicOff, ShieldCheck, Zap } from "lucide-react-native";

import { useAppTheme } from "../../../../store/useThemeStore";
import { getOfflineSttStatus } from "../../../../services/offline/voice/localSttService";

const MODES = [
  { id: "cloud", label: "Cloud AI", sub: "Online Assistant", icon: Cloud },
  { id: "hybrid_auto", label: "Hybrid", sub: "Auto fallback", icon: Zap },
  { id: "offline_only", label: "Offline Only", sub: "Local AI only", icon: ShieldCheck },
];

export default function ModeSwitcherCard({ engineMode, onSelectMode, blockedCalls = 0 }) {
  const { theme } = useAppTheme();
  const stt = getOfflineSttStatus();

  const badgeColor =
    engineMode === "offline_only" ? "#10b981" : engineMode === "hybrid_auto" ? "#f59e0b" : theme.accent;
  const badgeText =
    engineMode === "offline_only"
      ? `● OFFLINE · ${blockedCalls} blocked`
      : engineMode === "hybrid_auto"
        ? "● HYBRID AUTO"
        : "● CLOUD";

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.topRow}>
        <Text style={[styles.title, { color: theme.text }]}>AI Engine Mode</Text>
        <View style={[styles.pill, { backgroundColor: `${badgeColor}1F`, borderColor: `${badgeColor}66` }]}>
          <Text style={[styles.pillText, { color: badgeColor }]}>{badgeText}</Text>
        </View>
      </View>

      <View style={styles.grid}>
        {MODES.map((m) => {
          const active = engineMode === m.id;
          const Icon = m.icon;
          return (
            <Pressable
              key={m.id}
              onPress={() => {
                Haptics.selectionAsync();
                onSelectMode?.(m.id);
              }}
              style={({ pressed }) => [
                styles.modeBtn,
                {
                  backgroundColor: active ? theme.accentSoft : theme.surfaceSoft,
                  borderColor: active ? theme.accent : theme.border,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Icon size={15} color={active ? theme.accent : theme.textMuted} />
              <Text style={[styles.modeLabel, { color: active ? theme.text : theme.textSecondary }]}>
                {m.label}
              </Text>
              <Text style={[styles.modeSub, { color: theme.textMuted }]} numberOfLines={1}>
                {m.sub}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.scopeNote, { color: theme.textMuted }]}>
        Private On-Device Assistant — 100% offline replies · Login &amp; app features stay active.
      </Text>

      <View style={[styles.sttRow, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
        <MicOff size={13} color={stt.available ? "#10b981" : "#f59e0b"} />
        <Text style={[styles.sttText, { color: theme.textMuted }]} numberOfLines={2}>
          {stt.label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 12 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 14, fontWeight: "700" },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  pillText: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.4 },
  grid: { flexDirection: "row", gap: 8 },
  modeBtn: { flex: 1, alignItems: "center", gap: 4, borderRadius: 14, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 6 },
  modeLabel: { fontSize: 12, fontWeight: "700" },
  modeSub: { fontSize: 10, fontWeight: "500" },
  scopeNote: { fontSize: 11, lineHeight: 15, textAlign: "center" },
  sttRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  sttText: { flex: 1, fontSize: 11, lineHeight: 15 },
});
