import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ArrowDownLeft, ArrowUpRight, ExternalLink, History, Trash2 } from "lucide-react-native";
import { formatPalmShareBytes } from "../../../../services/palmshare/core/palmShareStore";

export default function PalmShareHistoryCard({ theme, history, onClearHistory }) {
  const openUri = (uri) => {
    if (!uri) return;
    Linking.openURL(uri).catch(() => {});
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <View style={styles.leftTitle}>
          <History size={16} color={theme.textMuted} />
          <Text style={[styles.cardTitle, { color: theme.text }]}>Recent Transfers ({history.length})</Text>
        </View>
        {history.length > 0 ? (
          <Pressable
            onPress={() => {
              Haptics.selectionAsync();
              onClearHistory();
            }}
            style={styles.clearBtn}
          >
            <Trash2 size={13} color="#ef4444" />
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        ) : null}
      </View>

      {history.length === 0 ? (
        <Text style={[styles.empty, { color: theme.textMuted }]}>
          No transfers yet. Sent and received files appear here (last 20).
        </Text>
      ) : (
        history.map((item, idx) => {
          const isRecv = item.direction === "recv";
          const ok = item.status === "success";
          return (
            <View key={item.id}>
              {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
              <View style={styles.itemRow}>
                <View
                  style={[
                    styles.dirBadge,
                    { backgroundColor: isRecv ? "rgba(56,189,248,0.16)" : "rgba(16,185,129,0.16)" },
                  ]}
                >
                  {isRecv ? (
                    <ArrowDownLeft size={14} color="#38bdf8" />
                  ) : (
                    <ArrowUpRight size={14} color="#10b981" />
                  )}
                </View>
                <View style={styles.flexOne}>
                  <Text style={[styles.fileName, { color: theme.text }]} numberOfLines={1}>
                    {item.fileName}
                  </Text>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>
                    {isRecv ? "Received" : "Sent"} · {formatPalmShareBytes(item.sizeBytes)}
                    {item.avgMBps > 0 ? ` · ${item.avgMBps.toFixed(1)} MB/s` : ""} ·{" "}
                    <Text style={{ color: ok ? "#10b981" : "#f59e0b" }}>{item.status}</Text>
                  </Text>
                </View>
                {item.savedUri ? (
                  <Pressable onPress={() => openUri(item.savedUri)} style={styles.openBtn}>
                    <ExternalLink size={14} color={theme.accent} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 8 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  leftTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  clearBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
  clearText: { fontSize: 11.5, fontWeight: "700", color: "#ef4444" },
  empty: { fontSize: 12, lineHeight: 16 },
  divider: { height: 1, width: "100%" },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 },
  dirBadge: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  fileName: { fontSize: 13, fontWeight: "600" },
  meta: { fontSize: 11, marginTop: 1 },
  openBtn: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
});
