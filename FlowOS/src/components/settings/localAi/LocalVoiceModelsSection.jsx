import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { AlertTriangle, Download, Mic, Trash2, Volume2, X } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import {
  VOICE_MODEL_CATALOG,
  VOICE_PAIRS,
  cancelVoiceModelDownload,
  clearAllVoiceModels,
  deleteVoiceModel,
  downloadVoiceModel,
  getTotalVoiceStorageMb,
  getVoiceManifest,
} from "../../../services/offline/sherpa/localVoiceModelManager";
import { isSherpaAvailable, unloadAllSherpa } from "../../../services/offline/sherpa/sherpaVoiceEngine";
import { unloadStreamingStt } from "../../../services/offline/sherpa/sherpaStreamingStt";
import { speakLocalOffline } from "../../../services/offline/voice/localTtsService";

const STT_LANGS = [
  { id: "auto", label: "Auto" },
  { id: "hi", label: "Hindi" },
  { id: "en", label: "English" },
];

export default function LocalVoiceModelsSection({ voiceModels = {}, onUpdateVoiceModels }) {
  const { theme } = useAppTheme();
  const [manifest, setManifest] = useState({});
  const [storageMb, setStorageMb] = useState(0);
  const [progressMap, setProgressMap] = useState({});
  const [statusMsg, setStatusMsg] = useState("");
  const sherpaReady = isSherpaAvailable();

  const refresh = async () => {
    const [m, total] = await Promise.all([getVoiceManifest(), getTotalVoiceStorageMb()]);
    setManifest(m);
    setStorageMb(total);
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleDownload = async (model) => {
    Haptics.selectionAsync();
    setStatusMsg("");
    setProgressMap((p) => ({ ...p, [model.id]: { progress: 0, stage: "download" } }));
    try {
      await downloadVoiceModel(model.id, (dp) => {
        setProgressMap((p) => ({ ...p, [model.id]: dp }));
      });
      if (model.role === "tts_hi") onUpdateVoiceModels?.({ hindiVoiceId: model.id });
      if (model.role === "tts_en") onUpdateVoiceModels?.({ englishVoiceId: model.id });
      if (model.role === "stt") onUpdateVoiceModels?.({ sttModelId: model.id });
      setStatusMsg(`${model.name} ready offline.`);
      await refresh();
    } catch (err) {
      setStatusMsg(err?.message || "Download failed.");
    } finally {
      setProgressMap((p) => { const n = { ...p }; delete n[model.id]; return n; });
    }
  };

  const handleCancel = async (id) => {
    await cancelVoiceModelDownload(id);
    setProgressMap((p) => { const n = { ...p }; delete n[id]; return n; });
  };

  const handleDelete = async (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await Promise.all([unloadAllSherpa(), unloadStreamingStt()]);
    await deleteVoiceModel(id);
    await refresh();
  };

  const handleClearAll = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await Promise.all([unloadAllSherpa(), unloadStreamingStt()]);
    await clearAllVoiceModels();
    setStatusMsg("Cleared all voice models.");
    await refresh();
  };

  const handlePair = (pair) => {
    Haptics.selectionAsync();
    onUpdateVoiceModels?.({
      voicePair: pair.id,
      hindiVoiceId: pair.hi,
      englishVoiceId: pair.en,
    });
  };

  const handleHinglishTest = async () => {
    Haptics.selectionAsync();
    setStatusMsg("Synthesizing Hinglish test…");
    const sample = "नमस्ते! Your offline neural voice is ready. आज मौसम अच्छा लग रहा है।";
    const res = await speakLocalOffline(sample, { emotion: "happy" });
    if (res.engine === "sherpa_onnx") {
      setStatusMsg(`Neural Hinglish OK · ${res.segments} segs · synth ${res.synthMs}ms · play ${res.playMs}ms`);
    } else {
      setStatusMsg(`Fallback (${res.engine || "expo_speech"}) — download HI+EN neural models first`);
    }
  };

  const renderGroup = (title, role, activeId, onSetActive, IconComp) => {
    const items = VOICE_MODEL_CATALOG.filter((m) => m.role === role);
    return (
      <View style={styles.group}>
        <View style={styles.groupHead}>
          <IconComp size={14} color={theme.accent} />
          <Text style={[styles.miniLabel, { color: theme.textMuted }]}>{title}</Text>
        </View>
        {items.map((m) => {
          const installed = Boolean(manifest[m.id]);
          const active = activeId === m.id;
          const prog = progressMap[m.id];
          return (
            <View
              key={m.id}
              style={[
                styles.modelRow,
                {
                  backgroundColor: theme.surfaceSoft,
                  borderColor: active && installed ? "#10b981" : theme.border,
                },
              ]}
            >
              <View style={styles.rowTop}>
                <View style={styles.flexOne}>
                  <Text style={[styles.modelName, { color: theme.text }]}>{m.name}</Text>
                  <Text style={[styles.modelMeta, { color: theme.textMuted }]}>
                    {m.downloadMb} MB · {m.diskMb} MB disk · {m.license}
                    {m.nonCommercial ? " (NC)" : ""}
                  </Text>
                </View>
                {m.ramWarning ? (
                  <View style={styles.ramWarnPill}>
                    <Text style={styles.ramWarnText}>HEAVY RAM</Text>
                  </View>
                ) : null}
              </View>

              {prog ? (
                <View style={[styles.barTrack, { backgroundColor: theme.border }]}>
                  <View style={[styles.barFill, { backgroundColor: theme.accent, width: `${Math.max(4, Math.round((prog.progress || 0) * 100))}%` }]} />
                </View>
              ) : null}

              <View style={styles.btnRow}>
                {prog ? (
                  <Pressable onPress={() => handleCancel(m.id)} style={[styles.btn, styles.warnBtn]}>
                    <X size={12} color="#f59e0b" />
                    <Text style={[styles.btnText, { color: "#f59e0b" }]}>
                      {prog.stage === "extract" ? "Unpacking…" : `Cancel ${Math.round((prog.progress || 0) * 100)}%`}
                    </Text>
                  </Pressable>
                ) : !installed ? (
                  <Pressable
                    disabled={!sherpaReady}
                    onPress={() => handleDownload(m)}
                    style={[styles.btn, { backgroundColor: theme.accent, opacity: sherpaReady ? 1 : 0.45 }]}
                  >
                    <Download size={12} color={theme.accentText} />
                    <Text style={[styles.btnText, { color: theme.accentText }]}>Download</Text>
                  </Pressable>
                ) : (
                  <>
                    <Pressable
                      onPress={() => onSetActive(m.id)}
                      style={[styles.btn, { backgroundColor: active ? "#10b981" : theme.surface, borderWidth: 1, borderColor: active ? "#10b981" : theme.border }]}
                    >
                      <Text style={[styles.btnText, { color: active ? "#041018" : theme.text }]}>
                        {active ? "Active" : "Use"}
                      </Text>
                    </Pressable>
                    {role !== "stt" ? (
                      <Pressable
                        onPress={() =>
                          speakLocalOffline(
                            role === "tts_hi" ? "नमस्ते, मैं आपकी कैसे मदद कर सकता हूँ?" : "Hello, your offline English voice is ready.",
                            { emotion: "happy" }
                          )
                        }
                        style={[styles.btn, { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }]}
                      >
                        <Volume2 size={12} color={theme.text} />
                        <Text style={[styles.btnText, { color: theme.text }]}>Test</Text>
                      </Pressable>
                    ) : null}
                    <Pressable onPress={() => handleDelete(m.id)} style={[styles.btn, styles.delBtn]}>
                      <Trash2 size={12} color="#ef4444" />
                    </Pressable>
                  </>
                )}
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Volume2 size={16} color={theme.accent} />
        <Text style={[styles.title, { color: theme.text }]}>On-Device Voices &amp; Recognition</Text>
        <Text style={[styles.storageBadge, { color: theme.textMuted }]}>{storageMb} MB</Text>
      </View>

      {!sherpaReady ? (
        <View style={styles.warnBanner}>
          <AlertTriangle size={14} color="#f59e0b" />
          <Text style={styles.warnText}>Requires updated app build for local voices</Text>
        </View>
      ) : null}

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>GENDER-MATCHED VOICE PAIR</Text>
      <View style={styles.row}>
        {VOICE_PAIRS.map((p) => {
          const active = voiceModels.voicePair === p.id;
          return (
            <Pressable
              key={p.id}
              onPress={() => handlePair(p)}
              style={[styles.chip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
            >
              <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>{p.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: theme.textSecondary }]}>Devanagari Hindi hint for LLM</Text>
        <Switch
          value={Boolean(voiceModels.useDevanagariHint)}
          onValueChange={(v) => onUpdateVoiceModels?.({ useDevanagariHint: v })}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#fff"
        />
      </View>

      {renderGroup("HINDI NEURAL VOICE", "tts_hi", voiceModels.hindiVoiceId, (id) => onUpdateVoiceModels?.({ hindiVoiceId: id }), Volume2)}
      {renderGroup("ENGLISH NEURAL VOICE", "tts_en", voiceModels.englishVoiceId, (id) => onUpdateVoiceModels?.({ englishVoiceId: id }), Volume2)}

      <Pressable onPress={handleHinglishTest} style={[styles.hinglishBtn, { backgroundColor: theme.accent }]}>
        <Volume2 size={14} color={theme.accentText} />
        <Text style={[styles.hinglishText, { color: theme.accentText }]}>Test Mixed Hinglish Neural Voice</Text>
      </Pressable>

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>VOICE RECOGNITION LANGUAGE</Text>
      <View style={styles.row}>
        {STT_LANGS.map((l) => {
          const active = (voiceModels.sttLanguage || "auto") === l.id;
          return (
            <Pressable
              key={l.id}
              onPress={() => onUpdateVoiceModels?.({ sttLanguage: l.id })}
              style={[styles.chip, { backgroundColor: active ? theme.accentSoft : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
            >
              <Text style={[styles.chipText, { color: active ? theme.accent : theme.textMuted }]}>{l.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.modelMeta, { color: theme.textMuted }]}>
        Streaming runs in English mode; Auto &amp; Hindi modes use Whisper Tiny.
      </Text>

      {renderGroup("VOICE RECOGNITION MODEL", "stt", voiceModels.sttModelId, (id) => onUpdateVoiceModels?.({ sttModelId: id }), Mic)}

      <View style={styles.row}>
        <Pressable onPress={() => Promise.all([unloadAllSherpa(), unloadStreamingStt()]).then(() => setStatusMsg("Unloaded local voice engines to free memory."))} style={[styles.footerBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
          <Text style={[styles.btnText, { color: theme.text }]}>Free RAM</Text>
        </Pressable>
        <Pressable onPress={handleClearAll} style={[styles.footerBtn, styles.delBtn]}>
          <Trash2 size={12} color="#ef4444" />
          <Text style={[styles.btnText, { color: "#ef4444" }]}>Clear All Models</Text>
        </Pressable>
      </View>

      {statusMsg ? (
        <Text style={[styles.statusOut, { color: theme.accent }]}>{statusMsg}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 14, fontWeight: "700", flex: 1 },
  storageBadge: { fontSize: 11, fontWeight: "700" },
  warnBanner: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(245,158,11,0.12)", borderRadius: 10, padding: 9 },
  warnText: { flex: 1, fontSize: 11.5, color: "#fbbf24" },
  miniLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0, marginTop: 2 },
  group: { gap: 7 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  row: { flexDirection: "row", gap: 8 },
  chip: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  chipText: { fontSize: 11.5, fontWeight: "700" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  switchLabel: { fontSize: 12, fontWeight: "600" },
  modelRow: { borderRadius: 12, borderWidth: 1, padding: 10, gap: 6 },
  rowTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  flexOne: { flex: 1 },
  modelName: { fontSize: 13, fontWeight: "700" },
  modelMeta: { fontSize: 10.5, marginTop: 2 },
  ramWarnPill: { backgroundColor: "rgba(239,68,68,0.16)", borderColor: "rgba(239,68,68,0.45)", borderWidth: 1, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  ramWarnText: { color: "#f87171", fontSize: 9, fontWeight: "800" },
  barTrack: { height: 5, borderRadius: 999, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 999 },
  btnRow: { flexDirection: "row", gap: 7 },
  btn: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 6 },
  warnBtn: { backgroundColor: "rgba(245,158,11,0.14)", borderWidth: 1, borderColor: "rgba(245,158,11,0.4)" },
  delBtn: { backgroundColor: "rgba(239,68,68,0.12)", borderWidth: 1, borderColor: "rgba(239,68,68,0.35)" },
  btnText: { fontSize: 11, fontWeight: "700" },
  hinglishBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 10 },
  hinglishText: { fontSize: 12.5, fontWeight: "700" },
  footerBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 11, borderWidth: 1, paddingVertical: 9 },
  statusOut: { fontSize: 11.5, fontWeight: "600", lineHeight: 16 },
});
