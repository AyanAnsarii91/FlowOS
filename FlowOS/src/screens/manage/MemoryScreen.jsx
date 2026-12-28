import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Plus } from "lucide-react-native";

import { useSessionStore } from "../../store/useSessionStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";
import EventCard from "../../components/timeline/EventCard";
import MemoryCard from "../../components/memory/MemoryCard";
import CoreContextCard from "../../components/memory/CoreContextCard";
import AddMemoryModal from "../../components/memory/AddMemoryModal";

const SEGMENTS = [
  { key: "timeline", label: "Timeline" },
  { key: "memories", label: "Memories" },
];

const FILTERS = [
  { key: "all", label: "All" },
  { key: "plan", label: "Plans" },
  { key: "habit", label: "Habits" },
  { key: "note", label: "Notes" },
];

export default function MemoryScreen() {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const timelineEvents = useSessionStore((s) => s.timelineEvents);
  const memoryItems = useSessionStore((s) => s.memoryItems);
  const isLoadingMemories = useSessionStore((s) => s.isLoadingMemories);
  const memoryError = useSessionStore((s) => s.memoryError);
  const userName = useSessionStore((s) => s.userName);
  const companionName = useSessionStore((s) => s.companionName);
  const personalContext = useSessionStore((s) => s.personalContext);

  const loadMemories = useSessionStore((s) => s.loadMemories);
  const addMemory = useSessionStore((s) => s.addMemory);
  const removeMemory = useSessionStore((s) => s.removeMemory);
  const savePersonalContext = useSessionStore((s) => s.savePersonalContext);

  const [segment, setSegment] = useState("timeline");
  const [filter, setFilter] = useState("all");
  const [addVisible, setAddVisible] = useState(false);

  useEffect(() => {
    loadMemories();
  }, [loadMemories]);

  const filteredMemories = useMemo(() => {
    if (filter === "all") return memoryItems;
    return memoryItems.filter((item) => item.type === filter);
  }, [memoryItems, filter]);

  const listData = segment === "timeline" ? timelineEvents : filteredMemories;

  const handleDelete = async (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await removeMemory(id);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />

      <View
        style={[
          styles.inner,
          {
            paddingTop: insets.top + 14,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.title, { color: theme.text }]}>Memory</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>
              Ambient event log &amp; live Personal Memory
            </Text>
          </View>

          <Pressable
            onPress={() => {
              Haptics.selectionAsync();
              setAddVisible(true);
            }}
            style={[styles.addBtn, { backgroundColor: theme.accent }]}
            accessibilityRole="button"
            accessibilityLabel="Add memory"
          >
            <Plus size={20} color={theme.accentText} strokeWidth={2.5} />
          </Pressable>
        </View>

        <View
          style={[
            styles.segmentWrap,
            { backgroundColor: theme.surfaceSoft, borderColor: theme.border },
          ]}
        >
          {SEGMENTS.map((item) => {
            const active = segment === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  if (item.key !== segment) {
                    Haptics.selectionAsync();
                    setSegment(item.key);
                  }
                }}
                style={[
                  styles.segmentBtn,
                  active && {
                    backgroundColor: theme.surfaceStrong,
                    borderColor: theme.borderStrong,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: active ? theme.text : theme.textMuted },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {segment === "memories" ? (
          <>
            <CoreContextCard
              userName={userName}
              companionName={companionName}
              personalContext={personalContext}
              onSave={savePersonalContext}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
              style={styles.chipScroll}
            >
              {FILTERS.map((chip) => {
                const active = filter === chip.key;
                return (
                  <Pressable
                    key={chip.key}
                    onPress={() => {
                      if (chip.key !== filter) {
                        Haptics.selectionAsync();
                        setFilter(chip.key);
                      }
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.accentSoft : theme.surface,
                        borderColor: active ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? theme.accent : theme.textSecondary },
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}

        {memoryError && segment === "memories" ? (
          <Text style={[styles.errorBanner, { color: theme.warning }]}>
            {memoryError}
          </Text>
        ) : null}

        <View style={styles.listWrap}>
          <FlashList
            data={listData}
            keyExtractor={(item) => String(item.id)}
            renderItem={({ item }) =>
              segment === "timeline" ? (
                <EventCard event={item} />
              ) : (
                <MemoryCard item={item} onDelete={handleDelete} />
              )
            }
            ItemSeparatorComponent={() => <View style={styles.gap} />}
            refreshing={segment === "memories" ? isLoadingMemories : false}
            onRefresh={segment === "memories" ? loadMemories : undefined}
            ListEmptyComponent={
              <Text style={[styles.emptyText, { color: theme.textMuted }]}>
                {segment === "memories"
                  ? "No memories yet. Tap + to add one or pull to refresh."
                  : "No timeline events recorded yet."}
              </Text>
            }
            contentContainerStyle={{
              paddingBottom: Math.max(insets.bottom, 12) + 92,
              paddingTop: 4,
            }}
            showsVerticalScrollIndicator={false}
          />
        </View>
      </View>

      <AddMemoryModal
        visible={addVisible}
        onClose={() => setAddVisible(false)}
        onSave={addMemory}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  inner: { flex: 1, width: "100%" },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  title: { fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { fontSize: 13, fontWeight: "500", marginTop: 2 },
  addBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentWrap: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
    marginBottom: 12,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "transparent",
  },
  segmentLabel: { fontSize: 13, fontWeight: "700" },
  chipScroll: { flexGrow: 0, marginBottom: 10 },
  chipRow: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: "600" },
  errorBanner: { fontSize: 12, fontWeight: "500", marginBottom: 8 },
  listWrap: { flex: 1 },
  gap: { height: 10 },
  emptyText: { textAlign: "center", marginTop: 32, fontSize: 13 },
});
