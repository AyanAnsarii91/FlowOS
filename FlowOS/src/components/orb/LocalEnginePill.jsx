import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { getLocalConfigSync, subscribeLocalConfig } from "../../services/offline/core/offlineModeStore";
import { getTelemetrySnapshot, subscribeTelemetry } from "../../services/offline/core/localTelemetry";

/**
 * Subtle isolated session pill shown only when mode is hybrid_auto or offline_only.
 * Zero re-renders on FlowScreen itself; updates throttled to ~8 Hz via localTelemetry.
 */
export default function LocalEnginePill() {
  const [mode, setMode] = useState(() => getLocalConfigSync().engineMode);
  const [tel, setTel] = useState(() => {
    const t = getTelemetrySnapshot();
    return { generating: Boolean(t.generating), tps: t.liveTokPerSec || 0, lastTs: t.lastTurn?.ts || 0 };
  });

  useEffect(() => {
    const u1 = subscribeLocalConfig((c) => setMode(c.engineMode));
    const u2 = subscribeTelemetry((t) =>
      setTel({ generating: Boolean(t.generating), tps: t.liveTokPerSec || 0, lastTs: t.lastTurn?.ts || 0 })
    );
    return () => { u1?.(); u2?.(); };
  }, []);

  if (mode === "cloud") return null;

  const isOffline = mode === "offline_only";
  const color = isOffline ? "#10b981" : "#f59e0b";
  // Only show tok/s while actively generating or within 12s of an LLM turn (avoid stale standby flicker!)
  const showTps = tel.tps > 0 && (tel.generating || (tel.lastTs > 0 && Date.now() - tel.lastTs < 12000));
  const label = isOffline
    ? (showTps ? `OFFLINE · ${tel.tps} t/s` : "OFFLINE")
    : (showTps ? `LOCAL · ${tel.tps} t/s` : "HYBRID");

  return (
    <View style={[styles.pill, { backgroundColor: `${color}1F`, borderColor: `${color}66` }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.text, { color }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.6, fontVariant: ["tabular-nums"] },
});
