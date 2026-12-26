import { StyleSheet, Text, View } from "react-native";
import { Clock, Flame, ShieldAlert, Target } from "lucide-react-native";
import {
  computeBestHourWindow,
  computeFocusScore,
  computeTodayFocusMinutes,
  computeTopDistractor,
} from "../../../services/focus/focusAnalytics";

export default function FocusDashboardCard({ theme, store }) {
  const score = computeFocusScore(store);
  const todayMin = computeTodayFocusMinutes(store);
  const streak = store.habitProfile?.currentStreak || 0;
  const topDistractor = computeTopDistractor(store);
  const bestWindow = computeBestHourWindow(store);

  const scoreColor = score >= 75 ? "#10b981" : score >= 45 ? "#f59e0b" : "#38bdf8";

  const metrics = [
    { icon: Clock, color: "#38bdf8", label: "Focused Today", value: `${todayMin}m` },
    { icon: Flame, color: "#f59e0b", label: "Streak", value: `${streak}d` },
    { icon: ShieldAlert, color: "#f43f5e", label: "Top Distractor", value: topDistractor.count ? `${topDistractor.label} (${topDistractor.count})` : "None" },
    { icon: Target, color: "#10b981", label: "Best Window", value: bestWindow },
  ];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.topRow}>
        <View>
          <Text style={[styles.label, { color: theme.textMuted }]}>TODAY'S FOCUS SCORE</Text>
          <Text style={[styles.score, { color: scoreColor }]}>
            {score}<Text style={[styles.scoreMax, { color: theme.textMuted }]}> / 100</Text>
          </Text>
        </View>
        <View style={[styles.scorePill, { backgroundColor: `${scoreColor}22`, borderColor: `${scoreColor}55` }]}>
          <Text style={[styles.pillText, { color: scoreColor }]}>
            {score >= 75 ? "Locked In" : score >= 45 ? "Building" : "Starting"}
          </Text>
        </View>
      </View>

      <View style={styles.grid}>
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <View key={m.label} style={[styles.tile, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
              <Icon size={14} color={m.color} />
              <Text style={[styles.tileVal, { color: theme.text }]} numberOfLines={1}>{m.value}</Text>
              <Text style={[styles.tileLbl, { color: theme.textMuted }]}>{m.label}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 12 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { fontSize: 10.5, fontWeight: "700", letterSpacing: 1.3 },
  score: { fontSize: 32, fontWeight: "800", letterSpacing: -1, marginTop: 2 },
  scoreMax: { fontSize: 15, fontWeight: "600" },
  scorePill: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 5 },
  pillText: { fontSize: 11.5, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { width: "48%", flexGrow: 1, borderRadius: 12, borderWidth: 1, padding: 10, gap: 3 },
  tileVal: { fontSize: 14, fontWeight: "700" },
  tileLbl: { fontSize: 11 },
});
