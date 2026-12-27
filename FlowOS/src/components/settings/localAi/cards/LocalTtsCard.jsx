import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ExternalLink, Volume2 } from "lucide-react-native";

import { useAppTheme } from "../../../../store/useThemeStore";
import {
  getLocalTtsVoices,
  openAndroidTtsSettings,
  speakLocalOffline,
} from "../../../../services/offline/voice/localTtsService";

const SPEAK_MODES = [
  { id: "auto", label: "Auto" },
  { id: "force_local", label: "Force Local" },
  { id: "cloud_only", label: "Cloud Only" },
];

export default function LocalTtsCard({ ttsConfig, onUpdateTts }) {
  const { theme } = useAppTheme();
  const [voices, setVoices] = useState([]);

  useEffect(() => {
    getLocalTtsVoices().then((list) => setVoices(list.slice(0, 14))).catch(() => {});
  }, []);

  const patch = (p) => {
    Haptics.selectionAsync();
    onUpdateTts?.(p);
  };

  const handleTest = () => {
    Haptics.selectionAsync();
    speakLocalOffline("Namaste! Main FlowOS offline voice hoon — bina internet ke bol raha hoon.", {
      emotion: "happy",
    });
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Volume2 size={16} color={theme.accent} />
        <Text style={[styles.title, { color: theme.text }]}>Offline Local TTS (expo-speech)</Text>
      </View>

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>SPEAK MODE</Text>
      <View style={styles.row}>
        {SPEAK_MODES.map((m) => {
          const active = ttsConfig.speakMode === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => patch({ speakMode: m.id })}
              style={[styles.chip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
            >
              <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>
        INSTALLED VOICES ({voices.length}) · Install offline packs in Android TTS Settings
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.voiceList}>
        {voices.map((v) => {
          const active = ttsConfig.voiceId === v.identifier;
          return (
            <Pressable
              key={v.identifier}
              onPress={() => patch({ voiceId: v.identifier, language: v.language })}
              style={[styles.voicePill, { backgroundColor: active ? theme.accentSoft : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
            >
              <Text style={[styles.voiceLang, { color: active ? theme.accent : theme.text }]}>{v.language}</Text>
              <Text style={[styles.voiceMeta, { color: theme.textMuted }]} numberOfLines={1}>
                {v.quality} · {v.name.slice(0, 14)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {[
        ["Rate", Number(ttsConfig.rate).toFixed(2), () => patch({ rate: Math.max(0.6, Number((ttsConfig.rate - 0.05).toFixed(2))) }), () => patch({ rate: Math.min(1.6, Number((ttsConfig.rate + 0.05).toFixed(2))) })],
        ["Pitch", Number(ttsConfig.pitch).toFixed(2), () => patch({ pitch: Math.max(0.6, Number((ttsConfig.pitch - 0.05).toFixed(2))) }), () => patch({ pitch: Math.min(1.5, Number((ttsConfig.pitch + 0.05).toFixed(2))) })],
        ["Volume", Number(ttsConfig.volume).toFixed(1), () => patch({ volume: Math.max(0.1, Number((ttsConfig.volume - 0.1).toFixed(1))) }), () => patch({ volume: Math.min(1.0, Number((ttsConfig.volume + 0.1).toFixed(1))) })],
      ].map(([lbl, val, dec, inc]) => (
        <View key={lbl} style={styles.stepRow}>
          <Text style={[styles.label, { color: theme.textSecondary }]}>{lbl}</Text>
          <View style={styles.stepBtns}>
            <Pressable onPress={dec} style={[styles.stepBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
              <Text style={[styles.stepGlyph, { color: theme.text }]}>−</Text>
            </Pressable>
            <Text style={[styles.stepVal, { color: theme.text }]}>{val}</Text>
            <Pressable onPress={inc} style={[styles.stepBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
              <Text style={[styles.stepGlyph, { color: theme.text }]}>+</Text>
            </Pressable>
          </View>
        </View>
      ))}

      <View style={styles.row}>
        <Pressable onPress={handleTest} style={[styles.actionBtn, { backgroundColor: theme.accent }]}>
          <Volume2 size={13} color={theme.accentText} />
          <Text style={[styles.actionText, { color: theme.accentText }]}>Test Voice</Text>
        </Pressable>
        <Pressable onPress={() => openAndroidTtsSettings()} style={[styles.actionBtn, { backgroundColor: theme.surfaceSoft, borderWidth: 1, borderColor: theme.border }]}>
          <ExternalLink size={13} color={theme.text} />
          <Text style={[styles.actionText, { color: theme.text }]}>TTS Settings</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 9 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 14, fontWeight: "700" },
  miniLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0, marginTop: 3 },
  row: { flexDirection: "row", gap: 8 },
  chip: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  chipText: { fontSize: 11.5, fontWeight: "700" },
  voiceList: { gap: 8, paddingVertical: 2 },
  voicePill: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7, minWidth: 104 },
  voiceLang: { fontSize: 12, fontWeight: "700" },
  voiceMeta: { fontSize: 10, marginTop: 1 },
  stepRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { fontSize: 12.5, fontWeight: "600" },
  stepBtns: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: { width: 30, height: 30, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stepGlyph: { fontSize: 16, fontWeight: "700" },
  stepVal: { minWidth: 36, textAlign: "center", fontSize: 12.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 10, marginTop: 4 },
  actionText: { fontSize: 12, fontWeight: "700" },
});
