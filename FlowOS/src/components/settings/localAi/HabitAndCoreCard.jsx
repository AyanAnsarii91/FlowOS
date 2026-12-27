import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { useSessionStore } from "../../../store/useSessionStore";
import {
  getTopHabits,
  hydrateHabits,
  isHabitEnabled,
  setHabitEnabled,
} from "../../../services/habits/habitTracker";
import { resetHabitsAndDismiss } from "../../../services/habits/habitOrchestrator";
import { stopFocusMonitor } from "../../../services/focus/focusMonitor";
import {
  isEnabled as isAccessibilityEnabled,
  openAccessibilitySettings,
} from "../../../services/native/system/accessibility/accessibilityService";
import {
  canDrawOverlays,
  openOverlaySettings,
} from "../../../services/native/ui/skydiveExtrasService";
import {
  isIgnoringBatteryOptimizations,
  requestIgnoreBatteryOptimizations,
} from "../../../services/native/system/device/systemService";
import { openAutoStartSettings } from "../../../services/native/system/device/deviceControlService";

const fmtHour = (h) => {
  const n = ((Number(h) % 24) + 24) % 24;
  if (n === 0) return "12 AM";
  if (n === 12) return "12 PM";
  return n < 12 ? `${n} AM` : `${n - 12} PM`;
};

export default function HabitAndCoreCard({ theme, onStatus }) {
  const leanCoreMode = useSessionStore((s) => s.leanCoreMode !== false);
  const avatarEnabled = useSessionStore((s) => Boolean(s.avatarEnabled));
  const focusMateEnabled = useSessionStore((s) => Boolean(s.focusMateEnabled));
  const palmShareEnabled = useSessionStore((s) => Boolean(s.palmShareEnabled));
  const autoSendExplicitMessage = useSessionStore((s) => s.autoSendExplicitMessage !== false);
  const setLeanCoreMode = useSessionStore((s) => s.setLeanCoreMode);
  const setFeatureFlag = useSessionStore((s) => s.setFeatureFlag);

  const [habitsOn, setHabitsOn] = useState(true);
  const [topHabits, setTopHabits] = useState([]);
  const [health, setHealth] = useState({ access: false, overlay: false, battery: false });

  const refresh = () => {
    hydrateHabits()
      .then(() => {
        setHabitsOn(isHabitEnabled());
        setTopHabits(getTopHabits(5));
      })
      .catch(() => {});
    Promise.all([
      isAccessibilityEnabled().catch(() => false),
      canDrawOverlays().catch(() => false),
      isIgnoringBatteryOptimizations().catch(() => ({ ignoring: false })),
    ]).then(([a, o, b]) => {
      setHealth({
        access: Boolean(a),
        overlay: Boolean(o?.granted ?? o),
        battery: Boolean(b?.ignoring),
      });
    });
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleToggleHabits = (v) => {
    setHabitsOn(v);
    setHabitEnabled(v).catch(() => {});
  };

  const handleClearHabits = () => {
    resetHabitsAndDismiss()
      .then(() => {
        setTopHabits([]);
        onStatus?.("Learned habits cleared.");
      })
      .catch(() => {});
  };

  const handleToggleLean = (v) => {
    setLeanCoreMode(v);
    if (v) stopFocusMonitor();
  };

  const handleToggleFocus = (v) => {
    setFeatureFlag("focusMateEnabled", v);
    if (!v) stopFocusMonitor();
  };

  const healthChips = [
    { key: "acc", label: "Accessibility", ok: health.access, onPress: () => openAccessibilitySettings() },
    { key: "ovl", label: "Overlay", ok: health.overlay, onPress: () => openOverlaySettings() },
    { key: "bat", label: "Battery", ok: health.battery, onPress: () => requestIgnoreBatteryOptimizations() },
  ];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.text }]}>Habits, Lean Core &amp; Health</Text>

      <View style={styles.row}>
        <Text style={[styles.label, { color: theme.text }]}>Habit Suggestions (local, zero-LLM)</Text>
        <Switch value={habitsOn} onValueChange={handleToggleHabits} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
      </View>

      <View style={styles.row}>
        <View style={styles.flexOne}>
          <Text style={[styles.label, { color: theme.text }]}>Explicit Auto-Send</Text>
          <Text style={[styles.hint, { color: theme.textMuted }]}>Auto-taps Send only when recipient + message + send are explicit.</Text>
        </View>
        <Switch value={autoSendExplicitMessage} onValueChange={(v) => setFeatureFlag("autoSendExplicitMessage", v)} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
      </View>

      <Text style={[styles.meta, { color: theme.textMuted }]}>Top Learned Habits ({topHabits.length})</Text>
      {topHabits.length === 0 ? (
        <Text style={[styles.empty, { color: theme.textMuted }]}>No recurring app routines learned yet.</Text>
      ) : (
        topHabits.map((h) => (
          <View key={`${h.appKey}|${h.dayType}|${h.hourSlot}`} style={[styles.habitRow, { borderColor: theme.border }]}>
            <Text style={[styles.habitName, { color: theme.text }]} numberOfLines={1}>
              {h.appLabel} · ~{fmtHour(h.hourSlot)} ({h.dayType})
            </Text>
            <Text style={[styles.habitMeta, { color: theme.textMuted }]}>
              {h.count}×{h.dismissedCount > 0 ? ` · skip:${h.dismissedCount}` : ""}
            </Text>
          </View>
        ))
      )}

      <Pressable onPress={handleClearHabits} style={styles.clearBtn}>
        <Text style={styles.clearBtnText}>Clear Habits</Text>
      </Pressable>

      <View style={[styles.divider, { backgroundColor: theme.border }]} />

      <Text style={[styles.meta, { color: theme.textMuted }]}>Lean Core Mode · Off saves RAM on 6 GB devices</Text>
      <View style={styles.row}>
        <Text style={[styles.label, { color: theme.text }]}>Lean OS Core Preset</Text>
        <Switch value={leanCoreMode} onValueChange={handleToggleLean} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
      </View>
      <View style={styles.row}>
        <Text style={[styles.label, { color: theme.text }]}>Avatar 3D WebView</Text>
        <Switch value={avatarEnabled} onValueChange={(v) => setFeatureFlag("avatarEnabled", v)} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
      </View>
      <View style={styles.row}>
        <Text style={[styles.label, { color: theme.text }]}>FocusMate Coach</Text>
        <Switch value={focusMateEnabled} onValueChange={handleToggleFocus} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
      </View>
      <View style={styles.row}>
        <Text style={[styles.label, { color: theme.text }]}>PalmShare P2P</Text>
        <Switch value={palmShareEnabled} onValueChange={(v) => setFeatureFlag("palmShareEnabled", v)} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
      </View>

      <View style={[styles.divider, { backgroundColor: theme.border }]} />

      <Text style={[styles.meta, { color: theme.textMuted }]}>ColorOS / Realme Automation Health</Text>
      <View style={styles.chipRow}>
        {healthChips.map((c) => (
          <Pressable
            key={c.key}
            onPress={c.onPress}
            style={[
              styles.chip,
              {
                borderColor: c.ok ? "rgba(16,185,129,0.5)" : "rgba(239,68,68,0.5)",
                backgroundColor: c.ok ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)",
              },
            ]}
          >
            <Text style={[styles.chipText, { color: c.ok ? "#10b981" : "#ef4444" }]}>
              {c.label}: {c.ok ? "ON" : "OFF"}
            </Text>
          </Pressable>
        ))}
      </View>
      <Pressable onPress={() => openAutoStartSettings()} style={[styles.autoBtn, { borderColor: theme.border, backgroundColor: theme.surfaceSoft }]}>
        <Text style={[styles.autoBtnText, { color: theme.text }]}>Open ColorOS Auto-Start Settings</Text>
      </Pressable>
      <Text style={[styles.hint, { color: theme.textMuted }]}>
        Set Battery → Unrestricted &amp; enable Auto-start in ColorOS so Accessibility stays ON.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 8 },
  title: { fontSize: 14, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  flexOne: { flex: 1 },
  label: { fontSize: 12, fontWeight: "600" },
  hint: { fontSize: 10.5, lineHeight: 15 },
  meta: { fontSize: 11, fontWeight: "700", marginTop: 2 },
  empty: { fontSize: 11, fontStyle: "italic" },
  habitRow: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, paddingTop: 5, gap: 8 },
  habitName: { fontSize: 11.5, fontWeight: "600", flex: 1 },
  habitMeta: { fontSize: 11 },
  divider: { height: 1, width: "100%", marginVertical: 2 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontSize: 10.5, fontWeight: "700" },
  autoBtn: { alignItems: "center", paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  autoBtnText: { fontSize: 11.5, fontWeight: "700" },
  clearBtn: { alignItems: "center", paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: "rgba(239,68,68,0.4)", backgroundColor: "rgba(239,68,68,0.12)" },
  clearBtnText: { fontSize: 11.5, fontWeight: "700", color: "#ef4444" },
});
