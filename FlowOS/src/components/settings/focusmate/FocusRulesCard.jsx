import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ShieldCheck } from "lucide-react-native";
import { APP_CATALOG } from "../../../services/focus/focusStore";

const ESCALATION_MODES = [
  { key: "pill_only", label: "Pill Only" },
  { key: "pill_voice", label: "Pill + Voice" },
  { key: "notification", label: "Notification" },
];

export default function FocusRulesCard({
  theme,
  rules,
  perms,
  onUpdateRules,
  onOpenUsageSettings,
  onOpenAlarmSettings,
  onOpenOverlaySettings,
}) {
  const toggleApp = (pkg) => {
    Haptics.selectionAsync();
    const cur = rules.distractingApps || [];
    const next = cur.includes(pkg) ? cur.filter((p) => p !== pkg) : [...cur, pkg];
    onUpdateRules({ distractingApps: next });
  };

  const permChips = [
    { key: "usage", label: "Usage Access", ok: perms.usage, onPress: onOpenUsageSettings },
    { key: "alarm", label: "Exact Alarm", ok: perms.alarm ?? true, onPress: onOpenAlarmSettings },
    { key: "overlay", label: "Overlay", ok: perms.overlay, onPress: onOpenOverlaySettings },
  ];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <ShieldCheck size={16} color={theme.accent} />
        <Text style={[styles.cardTitle, { color: theme.text }]}>Anti-Distraction Rules</Text>
      </View>

      <Text style={[styles.label, { color: theme.textMuted }]}>DISTRACTING APPS (USAGESTATS)</Text>
      <View style={styles.chipWrap}>
        {APP_CATALOG.map((app) => {
          const active = (rules.distractingApps || []).includes(app.packageName);
          return (
            <Pressable
              key={app.packageName}
              onPress={() => toggleApp(app.packageName)}
              style={[
                styles.appChip,
                {
                  backgroundColor: active ? "rgba(244,63,94,0.16)" : theme.surfaceSoft,
                  borderColor: active ? "#f43f5e" : theme.border,
                },
              ]}
            >
              <Text style={[styles.appText, { color: active ? "#fb7185" : theme.textMuted }]}>
                {app.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.label, { color: theme.textMuted }]}>ESCALATION MODE (PRIVATE ON-DEVICE)</Text>
      <View style={styles.pillRow}>
        {ESCALATION_MODES.map((m) => {
          const active = rules.escalationMode === m.key;
          return (
            <Pressable
              key={m.key}
              onPress={() => { Haptics.selectionAsync(); onUpdateRules({ escalationMode: m.key }); }}
              style={[
                styles.pill,
                { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border },
              ]}
            >
              <Text style={[styles.pillText, { color: active ? theme.accentText : theme.text }]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Grace: {rules.gracePeriodSec}s · Cooldown: {rules.cooldownMin}m · Quiet Hours: {rules.quietStartHour}:00–{rules.quietEndHour}:00
      </Text>

      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <View style={styles.switchRow}>
        <View style={styles.flexOne}>
          <Text style={[styles.rowTitle, { color: theme.text }]}>Strict Coach (Opt-in)</Text>
          <Text style={[styles.rowSub, { color: theme.textMuted }]}>
            Uses Accessibility Service to gently bounce Home after Tier 2. OFF by default; never kills or locks apps.
          </Text>
        </View>
        <Switch
          value={rules.coachMode === "strict"}
          onValueChange={(v) => { Haptics.selectionAsync(); onUpdateRules({ coachMode: v ? "strict" : "gentle" }); }}
          trackColor={{ false: theme.surfaceSoft, true: "#f43f5e" }}
          thumbColor="#ffffff"
        />
      </View>

      <View style={styles.switchRow}>
        <View style={styles.flexOne}>
          <Text style={[styles.rowTitle, { color: theme.text }]}>Sync Habits to Cloud Memory</Text>
          <Text style={[styles.rowSub, { color: theme.textMuted }]}>
            Deduplicated /api/memory sync (online & non-offline_only)
          </Text>
        </View>
        <Switch
          value={Boolean(rules.syncToMemory)}
          onValueChange={(syncToMemory) => { Haptics.selectionAsync(); onUpdateRules({ syncToMemory }); }}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#ffffff"
        />
      </View>

      <Text style={[styles.label, { color: theme.textMuted }]}>JIT PERMISSIONS</Text>
      <View style={styles.pillRow}>
        {permChips.map((p) => (
          <Pressable
            key={p.key}
            onPress={p.onPress}
            style={[
              styles.permChip,
              {
                backgroundColor: p.ok ? "rgba(16,185,129,0.16)" : "rgba(245,158,11,0.16)",
                borderColor: p.ok ? "#10b981" : "#f59e0b",
              },
            ]}
          >
            <Text style={[styles.permText, { color: p.ok ? "#10b981" : "#f59e0b" }]}>
              {p.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 9 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  label: { fontSize: 10.5, fontWeight: "700", letterSpacing: 1.2, marginTop: 2 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  appChip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  appText: { fontSize: 11.5, fontWeight: "700" },
  pillRow: { flexDirection: "row", gap: 7 },
  pill: { flex: 1, borderRadius: 10, borderWidth: 1, paddingVertical: 8, alignItems: "center" },
  pillText: { fontSize: 11.5, fontWeight: "700" },
  meta: { fontSize: 11, fontWeight: "600" },
  divider: { height: 1, width: "100%", marginVertical: 2 },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  flexOne: { flex: 1 },
  rowTitle: { fontSize: 13, fontWeight: "600" },
  rowSub: { fontSize: 11, lineHeight: 15, marginTop: 1 },
  permChip: { flex: 1, borderRadius: 999, borderWidth: 1, paddingVertical: 6, alignItems: "center" },
  permText: { fontSize: 10.5, fontWeight: "700" },
});
