import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { BellRing, Brain, Lightbulb } from "lucide-react-native";
import { getAdaptiveSuggestion } from "../../../services/focus/focusAnalytics";
import { getFocusContextSnippet } from "../../../services/focus/focusRagEngine";

export default function FocusInsightsCard({ theme, store, onTestNudge }) {
  const suggestion = getAdaptiveSuggestion(store);
  const ragSnippet = getFocusContextSnippet({ maxChars: 420 });

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <Lightbulb size={16} color="#f59e0b" />
        <Text style={[styles.cardTitle, { color: theme.text }]}>Adaptive Insights &amp; Personal Memory</Text>
      </View>

      <Text style={[styles.suggestion, { color: theme.text }]}>{suggestion}</Text>

      <View style={[styles.ragBox, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
        <View style={styles.ragHeader}>
          <Brain size={13} color="#38bdf8" />
          <Text style={[styles.ragTitle, { color: "#38bdf8" }]}>Retrieved Context Preview (&lt; 300 tokens)</Text>
        </View>
        <Text style={[styles.ragText, { color: theme.textMuted }]}>{ragSnippet}</Text>
      </View>

      <Pressable
        onPress={() => { Haptics.selectionAsync(); onTestNudge(); }}
        style={[styles.testBtn, { backgroundColor: "rgba(56,189,248,0.14)", borderColor: "#38bdf8" }]}
      >
        <BellRing size={14} color="#38bdf8" />
        <Text style={[styles.testBtnText, { color: "#38bdf8" }]}>Test Distraction Nudge</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  suggestion: { fontSize: 12.5, lineHeight: 18 },
  ragBox: { borderRadius: 12, borderWidth: 1, padding: 10, gap: 5 },
  ragHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  ragTitle: { fontSize: 11, fontWeight: "700" },
  ragText: { fontSize: 11, lineHeight: 16 },
  testBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 11, borderWidth: 1, paddingVertical: 9 },
  testBtnText: { fontSize: 12.5, fontWeight: "700" },
});
