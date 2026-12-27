import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { AlertTriangle, Cpu, Download, Play, Square, Trash2 } from "lucide-react-native";

import { useAppTheme } from "../../../../store/useThemeStore";
import {
  OFFLINE_MODELS,
  deleteOfflineModel,
  downloadOfflineModel,
  getDownloadedMap,
  getModelRamVerdict,
  isLiteRtAvailable,
  isModelLoaded,
  loadSelectedModel,
  unloadOfflineModel,
} from "../../../../services/offline/llm/litertManager";

export default function ModelManagerCard({ selectedModelId, onSelectModel, loadState, onStatusChange }) {
  const { theme } = useAppTheme();
  const [downloadedMap, setDownloadedMap] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const sdkAvailable = isLiteRtAvailable();

  const refresh = () => setDownloadedMap(getDownloadedMap());

  useEffect(() => {
    refresh();
  }, [loadState, selectedModelId]);

  const handleDownload = async (model) => {
    Haptics.selectionAsync();
    setErrorMsg("");
    setBusyId(model.id);
    setProgress(0);
    try {
      await downloadOfflineModel(model.id, (p) => setProgress(p));
      await onSelectModel?.(model.id);
      refresh();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setErrorMsg(err?.message || "Model download failed.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setBusyId(null);
    }
  };

  const handleLoad = async (model) => {
    Haptics.selectionAsync();
    setErrorMsg("");
    setBusyId(model.id);
    try {
      await onSelectModel?.(model.id);
      await loadSelectedModel(model.id);
      onStatusChange?.();
      refresh();
    } catch (err) {
      setErrorMsg(err?.message || "Failed to load model.");
    } finally {
      setBusyId(null);
    }
  };

  const handleUnload = async () => {
    Haptics.selectionAsync();
    await unloadOfflineModel();
    onStatusChange?.();
    refresh();
  };

  const handleDelete = async (model) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setErrorMsg("");
    await deleteOfflineModel(model.id);
    onStatusChange?.();
    refresh();
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Cpu size={16} color={theme.accent} />
        <Text style={[styles.title, { color: theme.text }]}>On-Device Models (LiteRT-LM)</Text>
      </View>

      {!sdkAvailable ? (
        <View style={styles.warnBanner}>
          <AlertTriangle size={14} color="#f59e0b" />
          <Text style={styles.warnText}>LiteRT-LM native binding not detected in this APK.</Text>
        </View>
      ) : null}

      {OFFLINE_MODELS.map((m) => {
        const isSelected = selectedModelId === m.id;
        const cached = Boolean(downloadedMap[m.id]?.cached);
        const loaded = isModelLoaded(m.id);
        const busy = busyId === m.id;
        const verdict = getModelRamVerdict(m);
        const ramColor =
          verdict.level === "critical" ? "#ef4444" : verdict.level === "tight" ? "#f59e0b" : "#10b981";

        return (
          <View
            key={m.id}
            style={[
              styles.modelBox,
              {
                backgroundColor: theme.surfaceSoft,
                borderColor: loaded ? "#10b981" : isSelected ? theme.accent : theme.border,
              },
            ]}
          >
            <Pressable onPress={() => onSelectModel?.(m.id)} style={styles.modelTop}>
              <View style={styles.flexOne}>
                <Text style={[styles.modelName, { color: theme.text }]}>
                  {m.name} {m.recommended ? "★" : ""}
                </Text>
                <Text style={[styles.modelSub, { color: theme.textMuted }]}>
                  {m.sizeLabel} · {m.format} · {loaded ? "Loaded" : cached ? "Downloaded" : "Not downloaded"}
                </Text>
              </View>
              <View style={[styles.ramBadge, { backgroundColor: `${ramColor}1F`, borderColor: `${ramColor}55` }]}>
                <Text style={[styles.ramText, { color: ramColor }]}>{verdict.label}</Text>
              </View>
            </Pressable>

            <Text style={[styles.modelNote, { color: verdict.level === "critical" ? "#f87171" : theme.textMuted }]}>
              {m.note}
            </Text>

            {busy && !cached ? (
              <View style={[styles.barTrack, { backgroundColor: theme.border }]}>
                <View style={[styles.barFill, { backgroundColor: theme.accent, width: `${Math.max(4, Math.round(progress * 100))}%` }]} />
              </View>
            ) : null}

            <View style={styles.btnRow}>
              {!cached ? (
                <Pressable
                  disabled={busy || !sdkAvailable}
                  onPress={() => handleDownload(m)}
                  style={[styles.btn, { backgroundColor: theme.accent, opacity: !sdkAvailable ? 0.45 : 1 }]}
                >
                  {busy ? <ActivityIndicator size="small" color={theme.accentText} /> : <Download size={13} color={theme.accentText} />}
                  <Text style={[styles.btnText, { color: theme.accentText }]}>
                    {busy ? `${Math.round(progress * 100)}%` : "Download"}
                  </Text>
                </Pressable>
              ) : (
                <>
                  {loaded ? (
                    <Pressable onPress={handleUnload} style={[styles.btn, styles.warnBtn]}>
                      <Square size={12} color="#f59e0b" />
                      <Text style={[styles.btnText, { color: "#f59e0b" }]}>Unload</Text>
                    </Pressable>
                  ) : (
                    <Pressable disabled={busy} onPress={() => handleLoad(m)} style={[styles.btn, { backgroundColor: "#10b981" }]}>
                      {busy ? <ActivityIndicator size="small" color="#041018" /> : <Play size={12} color="#041018" />}
                      <Text style={[styles.btnText, { color: "#041018" }]}>{busy ? "Loading…" : "Load"}</Text>
                    </Pressable>
                  )}
                  <Pressable onPress={() => handleDelete(m)} style={[styles.btn, styles.delBtn]}>
                    <Trash2 size={12} color="#ef4444" />
                    <Text style={[styles.btnText, { color: "#ef4444" }]}>Delete</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        );
      })}

      {errorMsg ? <Text style={styles.errText}>{errorMsg}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 14, fontWeight: "700" },
  warnBanner: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(245,158,11,0.12)", borderRadius: 10, padding: 9 },
  warnText: { flex: 1, fontSize: 11.5, color: "#fbbf24" },
  modelBox: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 6 },
  modelTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  flexOne: { flex: 1 },
  modelName: { fontSize: 13.5, fontWeight: "700" },
  modelSub: { fontSize: 11, marginTop: 2 },
  modelNote: { fontSize: 11, lineHeight: 15 },
  ramBadge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  ramText: { fontSize: 9.5, fontWeight: "700" },
  barTrack: { height: 5, borderRadius: 999, overflow: "hidden", marginTop: 4 },
  barFill: { height: "100%", borderRadius: 999 },
  btnRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  btn: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  warnBtn: { backgroundColor: "rgba(245,158,11,0.14)", borderWidth: 1, borderColor: "rgba(245,158,11,0.4)" },
  delBtn: { backgroundColor: "rgba(239,68,68,0.12)", borderWidth: 1, borderColor: "rgba(239,68,68,0.35)" },
  btnText: { fontSize: 11.5, fontWeight: "700" },
  errText: { color: "#f87171", fontSize: 11.5, marginTop: 2 },
});
