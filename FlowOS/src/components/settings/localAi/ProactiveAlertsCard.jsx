import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import {
  clearAmbientBuffer,
  getActiveClaimsSync,
  getAmbientBufferCount,
  hydrateAmbientBuffer,
} from "../../../services/wake/ambientMemoryBuffer";
import { clearAmbientMemoriesApi } from "../../../services/ai/apiClient";
import { sendControlFrame } from "../../../services/native/voice/voiceService";

export default function ProactiveAlertsCard({
  theme,
  streamEnInstalled = false,
  onEnableStreamEn,
  onCleared,
}) {
  const [proactiveEnabled, setProactiveEnabled] = useState(true);
  const [batteryAlertsEnabled, setBatteryAlertsEnabled] = useState(true);
  const [claims, setClaims] = useState([]);
  const [ambientCount, setAmbientCount] = useState(0);

  const refresh = () => {
    hydrateAmbientBuffer()
      .then(() => {
        setClaims(getActiveClaimsSync());
        getAmbientBufferCount().then(setAmbientCount).catch(() => {});
      })
      .catch(() => {});
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleClear = () => {
    clearAmbientBuffer().then(() => {
      setClaims([]);
      setAmbientCount(0);
      onCleared?.();
    });
    sendControlFrame({ type: "clear_ambient" }).catch(() => {});
    clearAmbientMemoriesApi().catch(() => {});
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.text }]}>Proactive Promises &amp; Alerts</Text>
      <View style={styles.row}>
        <Text style={[styles.sub, { color: theme.text }]}>Contradiction &amp; Promise Nudges</Text>
        <Switch
          value={proactiveEnabled}
          onValueChange={setProactiveEnabled}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#fff"
        />
      </View>
      <View style={styles.row}>
        <Text style={[styles.sub, { color: theme.text }]}>Low Battery Alerts (&lt;= 20%)</Text>
        <Switch
          value={batteryAlertsEnabled}
          onValueChange={setBatteryAlertsEnabled}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#fff"
        />
      </View>

      {streamEnInstalled ? (
        <Pressable
          onPress={onEnableStreamEn}
          style={[styles.streamBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
        >
          <Text style={[styles.streamBtnText, { color: theme.accent }]}>
            Switch to Live Streaming (EN · Fast)
          </Text>
        </Pressable>
      ) : null}

      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Active promises / plans ({claims.length}) · Ambient items ({ambientCount})
      </Text>
      {claims.length === 0 ? (
        <Text style={[styles.empty, { color: theme.textMuted }]}>
          No active plans or promises captured yet.
        </Text>
      ) : (
        claims.slice(-4).reverse().map((c) => (
          <View key={c.id} style={[styles.claimRow, { borderColor: theme.border }]}>
            <Text style={[styles.claimText, { color: theme.text }]} numberOfLines={2}>
              [{c.kind}] {c.rawText}
            </Text>
            <Text style={[styles.claimMeta, { color: theme.textMuted }]}>
              {[c.targetDate, c.dayPart, c.hour24 !== null ? `${c.hour24}:00` : null].filter(Boolean).join(" · ") || "Active"}
            </Text>
          </View>
        ))
      )}

      <Pressable onPress={handleClear} style={styles.clearBtn}>
        <Text style={styles.clearBtnText}>Clear Promises &amp; Ambient (Local + Cloud)</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 8 },
  title: { fontSize: 14, fontWeight: "700" },
  sub: { fontSize: 11.5, lineHeight: 16 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  meta: { fontSize: 11, fontWeight: "600", marginTop: 2 },
  empty: { fontSize: 11, fontStyle: "italic" },
  claimRow: { borderTopWidth: 1, paddingTop: 6, gap: 2 },
  claimText: { fontSize: 11.5, fontWeight: "600" },
  claimMeta: { fontSize: 10.5 },
  streamBtn: { alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  streamBtnText: { fontSize: 11.5, fontWeight: "700" },
  clearBtn: { alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: "rgba(239,68,68,0.4)", backgroundColor: "rgba(239,68,68,0.12)" },
  clearBtnText: { fontSize: 11.5, fontWeight: "700", color: "#ef4444" },
});
