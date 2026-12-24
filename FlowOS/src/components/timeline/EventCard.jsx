import { StyleSheet, Text, View } from "react-native";
import {
  AlertTriangle,
  Headphones,
  Radio,
  ShieldCheck,
  Sparkles,
} from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";

const EVENT_ICON = {
  alert: { icon: AlertTriangle, color: "#ef4444", bg: "rgba(239, 68, 68, 0.14)", border: "rgba(239, 68, 68, 0.34)" },
  session: { icon: Radio, color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.14)", border: "rgba(14, 165, 233, 0.26)" },
  audio: { icon: Headphones, color: "#10b981", bg: "rgba(16, 185, 129, 0.14)", border: "rgba(16, 185, 129, 0.25)" },
  system: { icon: ShieldCheck, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.14)", border: "rgba(139, 92, 246, 0.24)" },
  memory: { icon: Sparkles, color: "#f59e0b", bg: "rgba(245, 158, 11, 0.14)", border: "rgba(245, 158, 11, 0.26)" },
};

export default function EventCard({ event }) {
  const { theme } = useAppTheme();
  const config = EVENT_ICON[event.type] || EVENT_ICON.system;
  const Icon = config.icon;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.surface,
          borderColor: event.type === "alert" ? config.border : theme.border,
        },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: config.bg }]}>
        <Icon size={14} color={config.color} strokeWidth={2.2} />
      </View>

      <Text style={[styles.summary, { color: theme.text }]} numberOfLines={2}>
        {event.summary}
      </Text>

      <Text style={[styles.timestamp, { color: theme.textMuted }]}>
        {event.timestamp}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  summary: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 18,
  },
  timestamp: {
    fontSize: 11,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
});
