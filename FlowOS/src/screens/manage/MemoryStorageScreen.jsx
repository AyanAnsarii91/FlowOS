import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Database, Search, Sparkles, Trash2 } from "lucide-react-native";

import {
  clearChatMemories,
  deleteMemory,
  fetchMemories,
  fetchMemoryStats,
} from "../../services/ai/apiClient";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";

const formatBytes = (bytes = 0) => {
  const kb = bytes / 1024;
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MB`;
  if (bytes < 1024) return `${bytes} B`;
  return `${kb.toFixed(1)} KB`;
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "profile", label: "Profile" },
  { key: "chat", label: "Chat" },
];

export default function MemoryStorageScreen({ onBack, onEditPersonalization }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [stats, setStats] = useState({ usedBytes: 0, limitBytes: 10 * 1024 * 1024, count: 0, breakdown: { profileBytes: 0, profileCount: 0, chatBytes: 0, chatCount: 0 } });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, memRes] = await Promise.all([fetchMemoryStats(), fetchMemories({ limit: 200 })]);
      setStats({
        usedBytes: statsRes.usedBytes || 0,
        limitBytes: statsRes.limitBytes || 10 * 1024 * 1024,
        count: statsRes.count || 0,
        breakdown: statsRes.breakdown || { profileBytes: 0, profileCount: 0, chatBytes: 0, chatCount: 0 },
      });
      setItems(Array.isArray(memRes?.data) ? memRes.data : []);
    } catch (err) {
      setError(err?.message || "Failed to load memory storage.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      const isProfile = item.category === "profile" || String(item.key || "").startsWith("profile:");
      if (filter === "profile" && !isProfile) return false;
      if (filter === "chat" && isProfile) return false;
      if (q && !String(item.text || "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, query]);

  const handleDelete = async (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await deleteMemory(id);
      await loadAll();
    } catch (err) {
      setError(err?.message || "Failed to delete memory.");
    }
  };

  const confirmClearChat = () => {
    Haptics.selectionAsync();
    Alert.alert(
      "Clear Chat Memories?",
      "This removes all learned conversation facts while keeping your Personalization Profile safe.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: async () => {
            try {
              await clearChatMemories();
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              await loadAll();
            } catch (err) {
              setError(err?.message || "Failed to clear chat memories.");
            }
          },
        },
      ]
    );
  };

  const usageRatio = Math.min(1, stats.limitBytes > 0 ? stats.usedBytes / stats.limitBytes : 0);
  const isNearLimit = usageRatio >= 0.85;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <View style={[styles.inner, { paddingTop: insets.top + 14, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]}>
        <View style={styles.header}>
          <Pressable onPress={onBack} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <Text style={[styles.title, { color: theme.text }]}>Memory & Storage</Text>
        </View>

        {/* Usage Summary Card */}
        <View style={[styles.usageCard, { backgroundColor: theme.surface, borderColor: isNearLimit ? theme.dangerBorder : theme.borderStrong }]}>
          <View style={styles.usageTop}>
            <View style={styles.usageTitleRow}>
              <Database size={16} color={isNearLimit ? theme.danger : theme.accent} />
              <Text style={[styles.usageLabel, { color: theme.text }]}>
                {formatBytes(stats.usedBytes)} / {formatBytes(stats.limitBytes)}
              </Text>
            </View>
            <Text style={[styles.usagePct, { color: isNearLimit ? theme.danger : theme.textMuted }]}>
              {Math.round(usageRatio * 100)}% used
            </Text>
          </View>

          <View style={[styles.progressTrack, { backgroundColor: theme.surfaceSoft }]}>
            <View style={[styles.progressFill, { width: `${Math.max(usageRatio * 100, 1)}%`, backgroundColor: isNearLimit ? theme.danger : theme.accent }]} />
          </View>

          <View style={styles.breakdownRow}>
            <Text style={[styles.breakdownText, { color: theme.textSecondary }]}>
              Profile: {formatBytes(stats.breakdown.profileBytes)} ({stats.breakdown.profileCount})
            </Text>
            <Text style={[styles.breakdownText, { color: theme.textSecondary }]}>
              Chat Facts: {formatBytes(stats.breakdown.chatBytes)} ({stats.breakdown.chatCount})
            </Text>
          </View>

          {isNearLimit ? (
            <Text style={[styles.limitHint, { color: theme.warning }]}>
              Storage almost full — delete old facts to keep saving new memories.
            </Text>
          ) : null}
        </View>

        {/* Action Buttons */}
        <View style={styles.actionsRow}>
          <Pressable onPress={onEditPersonalization} style={[styles.actionBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
            <Sparkles size={14} color={theme.accent} />
            <Text style={[styles.actionText, { color: theme.accent }]}>Edit Personalization</Text>
          </Pressable>
          <Pressable onPress={confirmClearChat} style={[styles.actionBtn, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
            <Trash2 size={14} color={theme.dangerText} />
            <Text style={[styles.actionText, { color: theme.dangerText }]}>Clear Chat Memories</Text>
          </Pressable>
        </View>

        {/* Search & Filter */}
        <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Search size={15} color={theme.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search saved facts..."
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
          />
        </View>

        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable key={f.key} onPress={() => { Haptics.selectionAsync(); setFilter(f.key); }} style={[styles.chip, { backgroundColor: active ? theme.accentSoft : theme.surface, borderColor: active ? theme.accent : theme.border }]}>
                <Text style={[styles.chipText, { color: active ? theme.accent : theme.textSecondary }]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {error ? <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text> : null}

        {loading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={theme.accent} /></View>
        ) : (
          <View style={styles.listWrap}>
            <FlashList
              data={filteredItems}
              keyExtractor={(item) => String(item._id || item.id)}
              renderItem={({ item }) => {
                const isProfile = item.category === "profile" || String(item.key || "").startsWith("profile:");
                return (
                  <View style={[styles.itemCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.itemMetaRow}>
                        <Text style={[styles.tag, { color: isProfile ? theme.accent : theme.success }]}>
                          {isProfile ? "PROFILE" : "CHAT"}
                        </Text>
                        <Text style={[styles.byteBadge, { color: theme.textMuted }]}>
                          {formatBytes(item.bytes || 0)}
                        </Text>
                      </View>
                      <Text style={[styles.itemText, { color: theme.text }]}>{item.text}</Text>
                    </View>
                    <Pressable onPress={() => handleDelete(item._id || item.id)} hitSlop={8}>
                      <Trash2 size={16} color={theme.textMuted} />
                    </Pressable>
                  </View>
                );
              }}
              ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
              ListEmptyComponent={<Text style={[styles.empty, { color: theme.textMuted }]}>No saved memories match this view.</Text>}
              contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}
              refreshing={loading}
              onRefresh={loadAll}
              showsVerticalScrollIndicator={false}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  inner: { flex: 1, width: "100%", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
  usageCard: { borderRadius: 18, borderWidth: 1, padding: 15, gap: 10 },
  usageTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  usageTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  usageLabel: { fontSize: 16, fontWeight: "700" },
  usagePct: { fontSize: 12, fontWeight: "600" },
  progressTrack: { height: 7, borderRadius: 5, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 5 },
  breakdownRow: { flexDirection: "row", justifyContent: "space-between" },
  breakdownText: { fontSize: 12, fontWeight: "500" },
  limitHint: { fontSize: 11, fontWeight: "600" },
  actionsRow: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10, borderRadius: 12, borderWidth: 1 },
  actionText: { fontSize: 12, fontWeight: "700" },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9 },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: { flexDirection: "row", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "600" },
  errorText: { fontSize: 12, fontWeight: "600" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  listWrap: { flex: 1 },
  itemCard: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, padding: 12 },
  itemMetaRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tag: { fontSize: 10, fontWeight: "700", letterSpacing: 1 },
  byteBadge: { fontSize: 10, fontWeight: "600" },
  itemText: { fontSize: 13, lineHeight: 18 },
  empty: { textAlign: "center", marginTop: 32, fontSize: 13 },
});
