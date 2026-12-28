import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, CheckCircle2, Pause, Play, Square, Timer } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useSessionStore } from "../../../store/useSessionStore";
import { useResponsive } from "../../../utils/responsive";
import { hasUsageAccess, openUsageAccessSettings } from "../../../services/native/system/telemetry/usageStatsService";
import { openExactAlarmSettings } from "../../../services/native/system/personal/exactAlarmService";
import { canDrawOverlays, openOverlaySettings } from "../../../services/native/ui/skydiveExtrasService";
import {
  addFocusBlock,
  deleteFocusBlock,
  finishActiveBlock,
  getActiveElapsedSec,
  getFocusStoreSnapshot,
  hydrateFocusStore,
  pauseActiveBlock,
  resumeActiveBlock,
  snoozeActiveBlock,
  startActiveBlock,
  subscribeFocusStore,
  updateFocusRules,
} from "../../../services/focus/focusStore";
import { buildOfflineDailyRoutine, optimizeScheduleWithAi } from "../../../services/focus/focusPlanner";
import { startFocusMonitor, stopFocusMonitor, triggerTestNudge } from "../../../services/focus/focusMonitor";
import { syncPendingFocusMemories } from "../../../services/focus/focusRagEngine";

import FocusDashboardCard from "./FocusDashboardCard";
import FocusRoutineCard from "./FocusRoutineCard";
import FocusRulesCard from "./FocusRulesCard";
import FocusInsightsCard from "./FocusInsightsCard";

const formatTimer = (sec = 0) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

export default function FocusMateScreen({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [store, setStore] = useState(getFocusStoreSnapshot());
  const [elapsedSec, setElapsedSec] = useState(0);
  const [perms, setPerms] = useState({ usage: false, overlay: false, alarm: true });
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAdvice, setAiAdvice] = useState("");
  const [tab, setTab] = useState("schedule"); // "schedule" | "shield" | "insights"

  const refreshPerms = async () => {
    try {
      const [u, o] = await Promise.all([hasUsageAccess(), canDrawOverlays()]);
      setPerms({ usage: Boolean(u?.granted), overlay: Boolean(o?.granted ?? o), alarm: true });
    } catch { /* safe ignore */ }
  };

  const focusMateEnabled = useSessionStore((s) => Boolean(s.focusMateEnabled));

  useEffect(() => {
    hydrateFocusStore().then((snap) => {
      setStore(snap);
      if (focusMateEnabled && snap.activeBlock?.status === "active") startFocusMonitor();
      else stopFocusMonitor();
    });
    refreshPerms();
    const unsub = subscribeFocusStore((snap) => {
      setStore(snap);
      if (focusMateEnabled && snap.activeBlock?.status === "active") startFocusMonitor();
      else stopFocusMonitor();
    });
    const tick = setInterval(() => {
      setElapsedSec(getActiveElapsedSec(getFocusStoreSnapshot().activeBlock));
    }, 1000);
    return () => {
      unsub?.();
      clearInterval(tick);
    };
  }, [focusMateEnabled]);

  const handleFinish = async (completed) => {
    Haptics.selectionAsync();
    stopFocusMonitor();
    await finishActiveBlock(completed);
    syncPendingFocusMemories().catch(() => {});
  };

  const handleAiOptimize = async () => {
    setAiBusy(true);
    try {
      const res = await optimizeScheduleWithAi(store);
      setAiAdvice(res.advice || res.message || "");
    } finally {
      setAiBusy(false);
    }
  };

  const ab = store.activeBlock;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.inner,
          {
            paddingTop: insets.top + 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={onBack}
            style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <View style={styles.flexOne}>
            <Text style={[styles.title, { color: theme.text }]}>FocusMate AI</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>
              Smart daily focus coach · Zero nagging
            </Text>
          </View>
        </View>

        {ab ? (
          <View style={[styles.activeBanner, { backgroundColor: "rgba(16,185,129,0.12)", borderColor: "#10b981" }]}>
            <View style={styles.bannerTop}>
              <Timer size={18} color="#10b981" />
              <View style={styles.flexOne}>
                <Text style={[styles.bannerTitle, { color: theme.text }]} numberOfLines={1}>{ab.title}</Text>
                <Text style={[styles.bannerSub, { color: "#10b981" }]}>
                  {ab.status === "paused" ? "Paused" : "Active"} · {formatTimer(elapsedSec)} / {ab.plannedMin}m
                  {ab.snoozeUntilMs > Date.now() ? " · Snoozed" : ""}
                </Text>
              </View>
            </View>
            <View style={styles.bannerBtns}>
              <Pressable
                onPress={() => (ab.status === "paused" ? resumeActiveBlock() : pauseActiveBlock())}
                style={[styles.bBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
              >
                {ab.status === "paused" ? <Play size={13} color={theme.text} /> : <Pause size={13} color={theme.text} />}
                <Text style={[styles.bText, { color: theme.text }]}>{ab.status === "paused" ? "Resume" : "Pause"}</Text>
              </Pressable>
              <Pressable
                onPress={() => snoozeActiveBlock(5)}
                style={[styles.bBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
              >
                <Text style={[styles.bText, { color: theme.text }]}>Snooze 5m</Text>
              </Pressable>
              <Pressable
                onPress={() => handleFinish(true)}
                style={[styles.bBtn, { backgroundColor: "#10b981", borderColor: "#10b981" }]}
              >
                <CheckCircle2 size={13} color="#041018" />
                <Text style={[styles.bText, { color: "#041018" }]}>Done</Text>
              </Pressable>
              <Pressable
                onPress={() => handleFinish(false)}
                style={[styles.endBtn, { backgroundColor: "rgba(239,68,68,0.16)", borderColor: "#ef4444" }]}
              >
                <Square size={12} color="#ef4444" fill="#ef4444" />
              </Pressable>
            </View>
          </View>
        ) : null}

        <FocusDashboardCard theme={theme} store={store} />

        <View style={styles.tabRow}>
          {[
            { k: "schedule", l: "Schedule" },
            { k: "shield", l: "Shield" },
            { k: "insights", l: "Insights" },
          ].map((it) => {
            const act = tab === it.k;
            return (
              <Pressable key={it.k} onPress={() => { Haptics.selectionAsync(); setTab(it.k); }} style={[styles.tabPill, { backgroundColor: act ? theme.accent : theme.surface, borderColor: act ? theme.accent : theme.border }]}>
                <Text style={[styles.tabText, { color: act ? theme.accentText : theme.text }]}>{it.l}</Text>
              </Pressable>
            );
          })}
        </View>

        {tab === "schedule" ? (
          <FocusRoutineCard
            theme={theme}
            store={store}
            aiBusy={aiBusy}
            aiAdvice={aiAdvice}
            onAddBlock={addFocusBlock}
            onDeleteBlock={deleteFocusBlock}
            onStartBlock={startActiveBlock}
            onAutoBuild={() => buildOfflineDailyRoutine(store.goals)}
            onAiOptimize={handleAiOptimize}
          />
        ) : null}

        {tab === "shield" ? (
          <FocusRulesCard
            theme={theme}
            rules={store.rules}
            perms={perms}
            onUpdateRules={updateFocusRules}
            onOpenUsageSettings={openUsageAccessSettings}
            onOpenAlarmSettings={openExactAlarmSettings}
            onOpenOverlaySettings={openOverlaySettings}
          />
        ) : null}

        {tab === "insights" ? (
          <FocusInsightsCard
            theme={theme}
            store={store}
            onTestNudge={triggerTestNudge}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 2 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 12, marginTop: 1 },
  activeBanner: { borderRadius: 16, borderWidth: 1, padding: 12, gap: 10 },
  bannerTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  bannerTitle: { fontSize: 14.5, fontWeight: "700" },
  bannerSub: { fontSize: 11.5, fontWeight: "600", marginTop: 1 },
  bannerBtns: { flexDirection: "row", gap: 7, alignItems: "center" },
  bBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 10, borderWidth: 1, paddingVertical: 8 },
  bText: { fontSize: 11.5, fontWeight: "700" },
  endBtn: { width: 36, height: 34, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  tabRow: { flexDirection: "row", gap: 8 },
  tabPill: { flex: 1, paddingVertical: 9, borderRadius: 12, borderWidth: 1, alignItems: "center" },
  tabText: { fontSize: 12.5, fontWeight: "700" },
});
