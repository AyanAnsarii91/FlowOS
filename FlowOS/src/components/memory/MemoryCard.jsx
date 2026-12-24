import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  CalendarClock,
  Repeat,
  Sparkles,
  StickyNote,
  Trash2,
} from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";

const MEMORY_META = {
  plan: { label: "Plan", icon: CalendarClock, color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.14)" },
  habit: { label: "Habit", icon: Repeat, color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
  note: { label: "Note", icon: StickyNote, color: "#f59e0b", bg: "rgba(245, 158, 11, 0.14)" },
  preference: { label: "Pref", icon: Sparkles, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.14)" },
  conversation: { label: "Chat", icon: Sparkles, color: "#64748b", bg: "rgba(100, 116, 139, 0.14)" },
};

export default function MemoryCard({ item, onDelete }) {
  const { theme } = useAppTheme();
  const meta = MEMORY_META[item.type] || MEMORY_META.note;
  const Icon = meta.icon;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      <View style={styles.topRow}>
        <View style={[styles.badge, { backgroundColor: meta.bg }]}>
          <Icon size={12} color={meta.color} strokeWidth={2.2} />
          <Text style={[styles.badgeText, { color: meta.color }]}>
            {meta.label}
          </Text>
        </View>

        <View style={styles.rightMeta}>
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            {String(item.speaker || "owner").toUpperCase()} · {item.timestamp}
          </Text>
          {onDelete ? (
            <Pressable
              onPress={() => onDelete(item.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Delete memory"
            >
              <Trash2 size={14} color={theme.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <Text style={[styles.body, { color: theme.text }]}>{item.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  rightMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  metaText: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
  },
});
