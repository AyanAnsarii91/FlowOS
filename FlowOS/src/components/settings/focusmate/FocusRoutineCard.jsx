import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Play, Plus, Sparkles, Trash2, Wand2 } from "lucide-react-native";
import { formatMinOfDay } from "../../../services/focus/focusStore";

export default function FocusRoutineCard({
  theme,
  store,
  aiBusy,
  aiAdvice,
  onAddBlock,
  onDeleteBlock,
  onStartBlock,
  onAutoBuild,
  onAiOptimize,
}) {
  const [title, setTitle] = useState("");
  const [mins, setMins] = useState("45");

  const handleAdd = async () => {
    const clean = title.trim();
    if (!clean) return;
    Haptics.selectionAsync();
    const dur = Math.max(10, Number(mins) || 45);
    const now = new Date();
    const startMin = now.getHours() * 60 + now.getMinutes() + 10;
    await onAddBlock({ title: clean, startMin, endMin: startMin + dur });
    setTitle("");
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>Daily Focus Routine</Text>
        <Text style={[styles.count, { color: theme.textMuted }]}>{store.blocks.length} blocks</Text>
      </View>

      <View style={styles.addRow}>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="New block (e.g. DSA Practice)"
          placeholderTextColor={theme.textMuted}
          style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
        />
        <TextInput
          value={mins}
          onChangeText={setMins}
          keyboardType="number-pad"
          maxLength={3}
          style={[styles.minInput, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
        />
        <Pressable onPress={handleAdd} style={[styles.plusBtn, { backgroundColor: theme.accent }]}>
          <Plus size={16} color={theme.accentText} />
        </Pressable>
      </View>

      {store.blocks.map((block, idx) => {
        const dur = Math.max(5, (block.endMin || 600) - (block.startMin || 540));
        return (
          <View key={block.id}>
            {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
            <View style={styles.blockRow}>
              <View style={styles.flexOne}>
                <Text style={[styles.blockTitle, { color: theme.text }]} numberOfLines={1}>{block.title}</Text>
                <Text style={[styles.blockSub, { color: theme.textMuted }]}>
                  {formatMinOfDay(block.startMin)}–{formatMinOfDay(block.endMin)} · {dur}m · {block.status}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  onStartBlock({ blockId: block.id, title: block.title, goalId: block.goalId, plannedMin: dur });
                }}
                style={[styles.iconBtn, { backgroundColor: "rgba(16,185,129,0.16)" }]}
              >
                <Play size={13} color="#10b981" fill="#10b981" />
              </Pressable>
              <Pressable
                onPress={() => { Haptics.selectionAsync(); onDeleteBlock(block.id); }}
                style={[styles.iconBtn, { backgroundColor: "rgba(239,68,68,0.14)" }]}
              >
                <Trash2 size={13} color="#ef4444" />
              </Pressable>
            </View>
          </View>
        );
      })}

      <View style={styles.btnRow}>
        <Pressable
          onPress={() => { Haptics.selectionAsync(); onAutoBuild(); }}
          style={[styles.secBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
        >
          <Wand2 size={14} color={theme.accent} />
          <Text style={[styles.secBtnText, { color: theme.text }]}>Auto-Build</Text>
        </Pressable>
        <Pressable
          disabled={aiBusy}
          onPress={() => { Haptics.selectionAsync(); onAiOptimize(); }}
          style={[styles.secBtn, { backgroundColor: "rgba(167,139,250,0.14)", borderColor: "#a78bfa", opacity: aiBusy ? 0.6 : 1 }]}
        >
          <Sparkles size={14} color="#a78bfa" />
          <Text style={[styles.secBtnText, { color: "#a78bfa" }]}>
            {aiBusy ? "Optimizing…" : "AI Optimize"}
          </Text>
        </Pressable>
      </View>

      {aiAdvice ? (
        <View style={[styles.adviceBox, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
          <Text style={[styles.adviceText, { color: theme.text }]}>{aiAdvice}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 9 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  count: { fontSize: 11.5, fontWeight: "600" },
  addRow: { flexDirection: "row", gap: 7, alignItems: "center" },
  input: { flex: 1, borderRadius: 11, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8, fontSize: 12.5 },
  minInput: { width: 52, borderRadius: 11, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 8, fontSize: 12.5, textAlign: "center" },
  plusBtn: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  divider: { height: 1, width: "100%" },
  blockRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7 },
  flexOne: { flex: 1 },
  blockTitle: { fontSize: 13.5, fontWeight: "600" },
  blockSub: { fontSize: 11, marginTop: 1 },
  iconBtn: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  btnRow: { flexDirection: "row", gap: 8, marginTop: 2 },
  secBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 11, borderWidth: 1, paddingVertical: 9 },
  secBtnText: { fontSize: 12.5, fontWeight: "700" },
  adviceBox: { borderRadius: 11, borderWidth: 1, padding: 10 },
  adviceText: { fontSize: 11.5, lineHeight: 16 },
});
