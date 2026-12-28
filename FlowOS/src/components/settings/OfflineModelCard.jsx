import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Cpu, Download, Trash2 } from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";
import {
  DEFAULT_OFFLINE_MODEL_ID,
  OFFLINE_MODELS,
  deleteOfflineModel,
  downloadOfflineModel,
  getOfflineSettings,
  isOfflineModelLoaded,
  setOfflineModeEnabled,
} from "../../services/ai/offlineLlmService";

export default function OfflineModelCard() {
  const { theme } = useAppTheme();
  const [settings, setSettings] = useState({
    offlineModeEnabled: false,
    selectedOfflineModelId: DEFAULT_OFFLINE_MODEL_ID,
    offlineModelDownloaded: false,
  });
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState(null);

  const model =
    OFFLINE_MODELS.find((m) => m.id === settings.selectedOfflineModelId) || OFFLINE_MODELS[0];

  useEffect(() => {
    getOfflineSettings().then(setSettings).catch(() => {});
  }, []);

  const loaded = isOfflineModelLoaded(model.id);
  const statusLabel = downloading
    ? `Downloading ${Math.round(progress * 100)}%`
    : loaded
      ? "Loaded"
      : settings.offlineModelDownloaded
        ? "Ready"
        : "Not Downloaded";

  const statusColor = downloading
    ? theme.accent
    : loaded || settings.offlineModelDownloaded
      ? theme.success
      : theme.textMuted;

  const handleDownload = async () => {
    Haptics.selectionAsync();
    setErrorMsg(null);
    setDownloading(true);
    setProgress(0);
    try {
      await downloadOfflineModel(model.id, (p) => setProgress(p));
      const updated = await getOfflineSettings();
      setSettings(updated);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setErrorMsg(err?.message || "Failed to download offline model.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setErrorMsg(null);
    try {
      const updated = await deleteOfflineModel(model.id);
      setSettings(updated);
    } catch (err) {
      setErrorMsg(err?.message || "Failed to delete model.");
    }
  };

  const handleToggleOffline = async (nextVal) => {
    Haptics.selectionAsync();
    setErrorMsg(null);
    const updated = await setOfflineModeEnabled(nextVal);
    setSettings(updated);
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}>
          <Cpu size={18} color={theme.accent} />
        </View>
        <View style={styles.flexOne}>
          <Text style={[styles.title, { color: theme.text }]}>{model.name}</Text>
          <Text style={[styles.sub, { color: statusColor }]}>
            {model.sizeLabel} · {statusLabel}
          </Text>
        </View>

        {settings.offlineModelDownloaded ? (
          <Pressable
            onPress={handleDelete}
            style={({ pressed }) => [styles.actionBtn, styles.deleteBtn, pressed && { opacity: 0.75 }]}
          >
            <Trash2 size={14} color="#ef4444" />
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={handleDownload}
            disabled={downloading}
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: theme.accent, borderColor: theme.accent },
              (pressed || downloading) && { opacity: 0.78 },
            ]}
          >
            {downloading ? (
              <ActivityIndicator size="small" color={theme.accentText} />
            ) : (
              <Download size={14} color={theme.accentText} />
            )}
            <Text style={[styles.downloadText, { color: theme.accentText }]}>
              {downloading ? `${Math.round(progress * 100)}%` : "Download"}
            </Text>
          </Pressable>
        )}
      </View>

      {downloading ? (
        <View style={[styles.barTrack, { backgroundColor: theme.surfaceSoft }]}>
          <View style={[styles.barFill, { backgroundColor: theme.accent, width: `${Math.max(4, Math.round(progress * 100))}%` }]} />
        </View>
      ) : null}

      {errorMsg ? (
        <Text style={styles.errorText} numberOfLines={3}>
          {errorMsg}
        </Text>
      ) : null}

      <View style={[styles.divider, { backgroundColor: theme.border }]} />

      <View style={styles.toggleRow}>
        <View style={styles.flexOne}>
          <Text style={[styles.toggleTitle, { color: theme.text }]}>Use On-Device AI (Offline Mode)</Text>
          <Text style={[styles.toggleSub, { color: theme.textMuted }]}>
            {settings.offlineModelDownloaded ? "Run local AI on device" : "Download model first to enable"}
          </Text>
        </View>
        <Switch
          value={settings.offlineModeEnabled}
          onValueChange={handleToggleOffline}
          disabled={!settings.offlineModelDownloaded || downloading}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#ffffff"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBadge: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  title: { fontSize: 14, fontWeight: "700" },
  sub: { fontSize: 12, fontWeight: "600", marginTop: 2 },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  downloadText: { fontSize: 12, fontWeight: "700" },
  deleteBtn: { backgroundColor: "rgba(239, 68, 68, 0.12)", borderColor: "rgba(239, 68, 68, 0.35)" },
  deleteText: { fontSize: 12, fontWeight: "700", color: "#ef4444" },
  barTrack: { height: 6, borderRadius: 999, overflow: "hidden", marginTop: 12 },
  barFill: { height: "100%", borderRadius: 999 },
  errorText: { fontSize: 12, color: "#ef4444", marginTop: 10, lineHeight: 16 },
  divider: { height: 1, width: "100%", marginVertical: 12 },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  toggleTitle: { fontSize: 13.5, fontWeight: "700" },
  toggleSub: { fontSize: 11.5, marginTop: 1 },
});
