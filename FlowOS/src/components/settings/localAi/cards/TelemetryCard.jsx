import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Activity, Gauge, Trash2 } from "lucide-react-native";

import { useAppTheme } from "../../../../store/useThemeStore";
import { runLocalSpeedBenchmark } from "../../../../services/offline/llm/litertManager";
import { resetTelemetryHistory } from "../../../../services/offline/core/localTelemetry";

export default function TelemetryCard({ telemetry }) {
  const { theme } = useAppTheme();
  const [benching, setBenching] = useState(false);
  const [benchResult, setBenchResult] = useState(null);

  const handleBenchmark = async () => {
    Haptics.selectionAsync();
    setBenching(true);
    setBenchResult(null);
    try {
      const res = await runLocalSpeedBenchmark();
      setBenchResult({
        rating: res.rating,
        tps: res.telemetry?.tokPerSec || 0,
        ttft: res.telemetry?.ttftMs || 0,
        total: res.telemetry?.totalMs || 0,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setBenchResult({ error: err?.message || "Load a downloaded model first." });
    } finally {
      setBenching(false);
    }
  };

  const t = telemetry;
  const metrics = [
    ["Live tok/s", t.liveTokPerSec > 0 ? `${t.liveTokPerSec}` : "—"],
    ["TTFT", t.liveTtftMs > 0 ? `${t.liveTtftMs}ms` : "—"],
    ["Avg / Peak", `${t.avgTokPerSec || 0} / ${t.peakTokPerSec || 0}`],
    ["Context", `${t.contextUsed || 0}/${t.contextMax || 2048}`],
    ["Free RAM", t.freeRamMb ? `${t.freeRamMb} MB` : "—"],
    ["Cloud Calls", `${t.cloudCallsBlocked} blocked`],
  ];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Activity size={16} color={t.isLowMemory ? "#ef4444" : theme.accent} />
        <Text style={[styles.title, { color: theme.text }]}>Live Speed Telemetry</Text>
        <Text style={[styles.stateBadge, { color: t.loadState === "ready" ? "#10b981" : theme.textMuted }]}>
          {t.loadState.toUpperCase()} {t.loadTimeMs > 0 ? `· ${t.loadTimeMs}ms` : ""}
        </Text>
      </View>

      <View style={styles.grid}>
        {metrics.map(([k, v]) => (
          <View key={k} style={[styles.tile, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
            <Text style={[styles.metricKey, { color: theme.textMuted }]}>{k}</Text>
            <Text style={[styles.metricVal, { color: theme.text }]}>{v}</Text>
          </View>
        ))}
      </View>

      <View style={styles.btnRow}>
        <Pressable
          disabled={benching}
          onPress={handleBenchmark}
          style={[styles.benchBtn, { backgroundColor: theme.accent, opacity: benching ? 0.7 : 1 }]}
        >
          {benching ? <ActivityIndicator size="small" color={theme.accentText} /> : <Gauge size={14} color={theme.accentText} />}
          <Text style={[styles.benchText, { color: theme.accentText }]}>
            {benching ? "Benchmarking…" : "Run Speed Benchmark"}
          </Text>
        </Pressable>
        <Pressable onPress={() => resetTelemetryHistory()} style={[styles.clearBtn, { borderColor: theme.border, backgroundColor: theme.surfaceSoft }]}>
          <Trash2 size={14} color={theme.textMuted} />
        </Pressable>
      </View>

      {benchResult ? (
        <Text style={[styles.benchOut, { color: benchResult.error ? "#f87171" : "#10b981" }]}>
          {benchResult.error
            ? benchResult.error
            : `Benchmark: ${benchResult.rating} · ${benchResult.tps} tok/s · TTFT ${benchResult.ttft}ms · Total ${benchResult.total}ms (Private On-Device)`}
        </Text>
      ) : null}

      {t.history?.length > 0 ? (
        <View style={styles.histBox}>
          <Text style={[styles.histTitle, { color: theme.textMuted }]}>LAST {t.history.length} LOCAL TURNS</Text>
          {t.history.slice(0, 5).map((h, i) => (
            <Text key={`${h.ts}-${i}`} style={[styles.histRow, { color: theme.textSecondary }]}>
              {h.mode} · {h.outputTokens}tok · {h.tokPerSec} t/s · TTFT {h.ttftMs}ms · {h.totalMs}ms · {h.stopReason}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 14, fontWeight: "700", flex: 1 },
  stateBadge: { fontSize: 10, fontWeight: "700", letterSpacing: 0.6 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { width: "31%", flexGrow: 1, borderRadius: 12, borderWidth: 1, paddingVertical: 8, paddingHorizontal: 8 },
  metricKey: { fontSize: 9.5, fontWeight: "600" },
  metricVal: { fontSize: 12.5, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  btnRow: { flexDirection: "row", gap: 8 },
  benchBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 10 },
  benchText: { fontSize: 12.5, fontWeight: "700" },
  clearBtn: { width: 40, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  benchOut: { fontSize: 11.5, fontWeight: "600" },
  histBox: { gap: 3, marginTop: 2 },
  histTitle: { fontSize: 9.5, fontWeight: "700", letterSpacing: 1.0 },
  histRow: { fontSize: 10.5, fontVariant: ["tabular-nums"] },
});
