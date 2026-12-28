import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo-modules-core";
import { ArrowLeft, Copy, Pause, Play, RefreshCw, Share2, Trash2 } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useSessionStore } from "../../../store/useSessionStore";
import { useResponsive } from "../../../utils/responsive";
import { API_BASE_URL, HEALTH_URL } from "../../../config/apiConfig";
import client from "../../../services/ai/apiClient";
import { isOfflineOnlySync } from "../../../services/offline/core/offlineModeStore";
import {
  clearDevLogs,
  formatLogsForExport,
  getDevLogs,
  subscribeDevLogs,
} from "../../../services/dev/devLogBuffer";

const FILTER_TABS = [
  { key: "all", label: "All" },
  { key: "errors", label: "Errors" },
  { key: "voice", label: "Voice" },
  { key: "vision", label: "Vision" },
  { key: "emotes", label: "Emotes" },
  { key: "calling", label: "Calling" },
  { key: "native", label: "Native" },
];

const NATIVE_MODULES = [
  { name: "FlowAccessibility", label: "Accessibility" },
  { name: "FlowCallAgent", label: "CallAgent" },
  { name: "FlowMediaStore", label: "MediaStore" },
  { name: "FlowVoice", label: "Voice" },
  { name: "FlowBluetoothSco", label: "BT SCO" },
];

const getHostOnly = (rawUrl = "") => {
  try { return new URL(rawUrl).host; } catch { return String(rawUrl || "").replace(/^https?:\/\//, "").split("/")[0]; }
};

const readUpdatesMeta = () => {
  try {
    const Updates = require("expo-updates");
    return {
      channel: Updates.channel || "embedded",
      updateId: Updates.updateId ? String(Updates.updateId).slice(0, 8) : "embedded",
      createdAt: Updates.createdAt ? new Date(Updates.createdAt).toISOString().slice(0, 16).replace("T", " ") : "—",
      isEmbedded: Boolean(Updates.isEmbeddedLaunch),
    };
  } catch {
    return { channel: "unavailable", updateId: "—", createdAt: "—", isEmbedded: true };
  }
};

export default function DevDiagnosticsScreen({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();
  const listRef = useRef(null);

  const [logs, setLogs] = useState(() => getDevLogs());
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [healthText, setHealthText] = useState("Idle");
  const [devHealthText, setDevHealthText] = useState("Idle");
  const [copyToast, setCopyToast] = useState("");

  const updatesMeta = useMemo(() => readUpdatesMeta(), []);
  const appVersion = Constants.expoConfig?.version || "1.0.0";
  const nativeStates = useMemo(
    () => NATIVE_MODULES.map((m) => ({
      ...m,
      ok: Platform.OS === "android" && Boolean(requireOptionalNativeModule(m.name)),
    })),
    []
  );

  useEffect(() => {
    if (paused) return undefined;
    setLogs(getDevLogs());
    return subscribeDevLogs((next) => setLogs(next));
  }, [paused]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (filter !== "all" && item.tag !== filter) return false;
      if (q && !String(item.text || "").toLowerCase().includes(q)) return false;
      return true;
    }).slice().reverse();
  }, [logs, filter, search]);

  const checkHealth = async () => {
    setHealthText("Checking…");
    const t0 = Date.now();
    try {
      const resp = await fetch(HEALTH_URL);
      setHealthText(`${resp.ok ? "OK" : `HTTP ${resp.status}`} · ${Date.now() - t0}ms`);
    } catch {
      setHealthText(`Fail · ${Date.now() - t0}ms`);
    }
  };

  const checkDevHealth = async () => {
    setDevHealthText("Checking…");
    const t0 = Date.now();
    try {
      const { data } = await client.get("/api/assistant/dev-health", { timeout: 6000 });
      setDevHealthText(`OK · up ${data?.uptimeSec ?? 0}s · ws=${data?.activeWsCount ?? 0} · ${Date.now() - t0}ms`);
    } catch (err) {
      setDevHealthText(`Fail (${err?.response?.status || "net"}) · ${Date.now() - t0}ms`);
    }
  };

  const handleCopy = async () => {
    const payload = formatLogsForExport(filteredLogs.slice().reverse());
    try {
      const Clipboard = require("expo-clipboard");
      await Clipboard.setStringAsync(payload);
      setCopyToast("Copied!");
      setTimeout(() => setCopyToast(""), 1600);
    } catch {
      Share.share({ message: payload }).catch(() => {});
    }
  };

  const handleShare = () => {
    const payload = formatLogsForExport(filteredLogs.slice().reverse());
    Share.share({ message: payload || "(no logs)" }).catch(() => {});
  };

  const handleDumpSafeFlags = () => {
    const s = useSessionStore.getState();
    console.log("[config] safe_flags=", JSON.stringify({
      avatarEnabled: Boolean(s.avatarEnabled),
      voiceOutputMode: s.voiceOutputMode || "cloud_neural",
      offlineMode: Boolean(isOfflineOnlySync()),
      callingEnabled: Boolean(s.callingPrefs?.enabled),
      focusMateEnabled: Boolean(s.focusMateEnabled),
      palmShareEnabled: Boolean(s.palmShareEnabled),
    }));
  };

  const levelColor = (lvl) => (lvl === "error" ? "#f87171" : lvl === "warn" ? "#fbbf24" : "#7dd3fc");

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <View style={[styles.inner, { paddingTop: Math.max(insets.top, 24) + 10, paddingBottom: Math.max(insets.bottom, 10) + 12, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]}>
        <View style={styles.header}>
          <Pressable onPress={onBack} style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <View style={styles.flexOne}>
            <Text style={[styles.title, { color: theme.text }]}>Developer Diagnostics</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>Owner-only runtime info & redacted live logs</Text>
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.mono, { color: theme.text }]}>
            {`v${appVersion} · ch=${updatesMeta.channel} · upd=${updatesMeta.updateId} · ${updatesMeta.isEmbedded ? "embedded" : updatesMeta.createdAt}`}
          </Text>
          <Text style={[styles.mono, { color: theme.textMuted }]}>{`Host: ${getHostOnly(API_BASE_URL)}`}</Text>
          <View style={styles.healthRow}>
            <Pressable onPress={checkHealth} style={[styles.miniBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
              <RefreshCw size={12} color={theme.accent} />
              <Text style={[styles.miniBtnText, { color: theme.text }]}>Check Health</Text>
            </Pressable>
            <Pressable onPress={checkDevHealth} style={[styles.miniBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
              <Text style={[styles.miniBtnText, { color: theme.accent }]}>Test Dev Health</Text>
            </Pressable>
          </View>
          <Text style={[styles.monoSmall, { color: theme.textMuted }]}>{`Health: ${healthText}  |  Dev: ${devHealthText}`}</Text>
          <View style={styles.nativeRow}>
            {nativeStates.map((m) => (
              <View key={m.name} style={styles.nativeItem}>
                <View style={[styles.dot, { backgroundColor: m.ok ? "#10b981" : "#ef4444" }]} />
                <Text style={[styles.nativeText, { color: theme.textMuted }]}>{m.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.quickRow}>
          <Pressable onPress={() => console.warn("[config] dev_diagnostics_test_warning")} style={[styles.miniBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
            <Text style={[styles.miniBtnText, { color: "#fbbf24" }]}>Log Test Warning</Text>
          </Pressable>
          <Pressable onPress={handleDumpSafeFlags} style={[styles.miniBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
            <Text style={[styles.miniBtnText, { color: theme.text }]}>Dump Safe Flags</Text>
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
          {FILTER_TABS.map((t) => {
            const active = filter === t.key;
            return (
              <Pressable key={t.key} onPress={() => setFilter(t.key)} style={[styles.chip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}>
                <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.toolbar}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Filter logs…"
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
          />
          <Pressable onPress={() => setPaused((p) => !p)} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {paused ? <Play size={14} color="#10b981" /> : <Pause size={14} color="#fbbf24" />}
          </Pressable>
          <Pressable onPress={clearDevLogs} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Trash2 size={14} color={theme.textMuted} />
          </Pressable>
          <Pressable onPress={handleCopy} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Copy size={14} color={theme.accent} />
          </Pressable>
          <Pressable onPress={handleShare} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Share2 size={14} color={theme.accent} />
          </Pressable>
        </View>
        {copyToast ? <Text style={styles.toast}>{copyToast}</Text> : null}

        <FlatList
          ref={listRef}
          data={filteredLogs}
          keyExtractor={(item) => String(item.id)}
          style={[styles.logBox, { backgroundColor: "#060b14", borderColor: theme.border }]}
          contentContainerStyle={styles.logContent}
          ListEmptyComponent={<Text style={styles.emptyText}>No matching logs yet.</Text>}
          renderItem={({ item }) => (
            <Text style={styles.logLine} selectable>
              <Text style={{ color: "#64748b" }}>{new Date(item.ts).toISOString().slice(11, 19)} </Text>
              <Text style={{ color: levelColor(item.level), fontWeight: "700" }}>{item.level === "error" ? "ERR" : item.level === "warn" ? "WRN" : "LOG"} </Text>
              <Text style={{ color: "#94a3b8" }}>[{item.tag}] </Text>
              <Text style={{ color: "#e2e8f0" }}>{item.text}</Text>
            </Text>
          )}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { flex: 1, width: "100%", alignSelf: "center", gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  backBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  title: { fontSize: 20, fontWeight: "700" },
  sub: { fontSize: 11 },
  card: { borderRadius: 14, borderWidth: 1, padding: 10, gap: 6 },
  mono: { fontSize: 11, fontFamily: Platform.OS === "android" ? "monospace" : "Courier" },
  monoSmall: { fontSize: 10, fontFamily: Platform.OS === "android" ? "monospace" : "Courier" },
  healthRow: { flexDirection: "row", gap: 8 },
  quickRow: { flexDirection: "row", gap: 8 },
  miniBtn: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
  miniBtnText: { fontSize: 11, fontWeight: "700" },
  nativeRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 2 },
  nativeItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  nativeText: { fontSize: 10, fontWeight: "600" },
  chipScroll: { flexGrow: 0, maxHeight: 36, height: 36 },
  chipRow: { alignItems: "center", gap: 6 },
  chip: { height: 30, paddingHorizontal: 11, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
  chipText: { fontSize: 11, fontWeight: "700" },
  toolbar: { flexDirection: "row", alignItems: "center", gap: 6 },
  searchInput: { flex: 1, height: 34, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, fontSize: 12 },
  iconBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  toast: { fontSize: 11, color: "#10b981", fontWeight: "700", textAlign: "right" },
  logBox: { flex: 1, borderRadius: 12, borderWidth: 1 },
  logContent: { padding: 8, gap: 4 },
  logLine: { fontSize: 10.5, lineHeight: 15, fontFamily: Platform.OS === "android" ? "monospace" : "Courier" },
  emptyText: { color: "#64748b", fontSize: 12, textAlign: "center", marginTop: 24 },
});
