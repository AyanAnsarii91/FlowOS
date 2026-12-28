import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, ChevronRight, Cpu, Gauge, Mic, Send, Shield, Square, Volume2 } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useResponsive } from "../../../utils/responsive";
import {
  getLocalConfigSync,
  hydrateLocalConfig,
  subscribeLocalConfig,
  updateLocalConfig,
} from "../../../services/offline/core/offlineModeStore";
import { getTelemetrySnapshot, subscribeTelemetry } from "../../../services/offline/core/localTelemetry";
import { runOfflineTurn, stopAllOfflineOutput } from "../../../services/offline/core/offlineRouter";
import { listenOnceOffline, stopOfflineStt } from "../../../services/offline/voice/localSttService";
import { isModelLoaded } from "../../../services/offline/llm/litertManager";
import { getVoiceManifest, getVoiceModelMeta } from "../../../services/offline/sherpa/localVoiceModelManager";
import { getWakeSettingsSync, hydrateWakeSettings, updateWakeSettings } from "../../../services/wake/wakeSessionController";
import { clearAmbientBuffer, getAmbientBufferCount } from "../../../services/wake/ambientMemoryBuffer";
import { clearAmbientMemoriesApi } from "../../../services/ai/apiClient";
import { sendControlFrame } from "../../../services/native/voice/voiceService";

import ModeSwitcherCard from "../localAi/cards/ModeSwitcherCard";
import ModelManagerCard from "../localAi/cards/ModelManagerCard";
import GenerationConfigCard from "../localAi/cards/GenerationConfigCard";
import LocalTtsCard from "../localAi/cards/LocalTtsCard";
import LocalVoiceModelsSection from "../localAi/LocalVoiceModelsSection";
import ProactiveAlertsCard from "../localAi/ProactiveAlertsCard";
import HabitAndCoreCard from "../localAi/HabitAndCoreCard";
import TelemetryCard from "../localAi/cards/TelemetryCard";

/**
 * Clean, jargon-free Hub -> 4 Focused Sub-Screens for Offline AI & Voice settings.
 * Reuses all existing rich model cards (size, RAM safety, Download/Load/Delete, telemetry).
 */
export default function OfflineAiHub({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [sub, setSub] = useState(null); // null | "models" | "voice" | "tuning" | "health"
  const [config, setConfig] = useState(getLocalConfigSync());
  const [telemetry, setTelemetry] = useState(getTelemetrySnapshot());
  const [voiceManifest, setVoiceManifest] = useState({});
  const [wakeCfg, setWakeCfg] = useState(() => getWakeSettingsSync());
  const [ambientCount, setAmbientCount] = useState(0);
  const [testInput, setTestInput] = useState("WhatsApp kholo");
  const [testRunning, setTestRunning] = useState(false);
  const [testOutput, setTestOutput] = useState("");
  const [testStream, setTestStream] = useState("");

  useEffect(() => {
    hydrateLocalConfig().then(setConfig).catch(() => {});
    hydrateWakeSettings().then(setWakeCfg).catch(() => {});
    getAmbientBufferCount().then(setAmbientCount).catch(() => {});
    getVoiceManifest().then(setVoiceManifest).catch(() => {});
    const unsubCfg = subscribeLocalConfig((next) => {
      setConfig(next);
      getVoiceManifest().then(setVoiceManifest).catch(() => {});
    });
    const unsubTel = subscribeTelemetry(setTelemetry);
    return () => { unsubCfg?.(); unsubTel?.(); };
  }, []);

  const handleUpdateConfig = async (patch) => {
    const next = await updateLocalConfig(patch);
    setConfig(next);
  };

  const handleRunTest = async () => {
    const prompt = String(testInput || "").trim();
    if (!prompt || testRunning) return;
    Haptics.selectionAsync();
    setTestRunning(true);
    setTestOutput("");
    setTestStream("");
    try {
      const res = await runOfflineTurn(prompt, { speak: true, onToken: (tok) => setTestStream((p) => p + tok) });
      setTestOutput(`${res.reply || "Done"} · ${res.totalMs}ms · Private On-Device`);
    } catch (err) {
      setTestOutput(`Could not run test: ${err?.message || "Try loading a model first."}`);
    } finally {
      setTestRunning(false);
    }
  };

  const handleMicTest = async () => {
    if (testRunning) return;
    Haptics.selectionAsync();
    setTestRunning(true);
    setTestOutput("Listening offline…");
    setTestStream("");
    try {
      const stt = await listenOnceOffline();
      if (!stt.ok || !stt.text) { setTestOutput(`Voice recognition: ${stt.reason || "no speech detected"}`); return; }
      setTestInput(stt.text);
      const res = await runOfflineTurn(stt.text, { sttMs: stt.sttMs, speak: true, onToken: (tok) => setTestStream((p) => p + tok) });
      setTestOutput(`"${stt.text}" → ${res.reply || "Done"} · ${res.totalMs}ms · Private On-Device`);
    } catch (err) {
      setTestOutput(`Error: ${err?.message || "Voice test failed."}`);
    } finally {
      setTestRunning(false);
    }
  };

  const handleStopTest = async () => {
    await stopOfflineStt();
    await stopAllOfflineOutput(true);
    setTestRunning(false);
  };

  const hiId = config.voiceModels?.hindiVoiceId || "hi_IN-rohan-medium";
  const enId = config.voiceModels?.englishVoiceId || "en_US-ryan-medium";
  const activeVoiceLabel = voiceManifest?.[enId]
    ? getVoiceModelMeta(enId)?.name || "English Voice"
    : voiceManifest?.[hiId]
      ? getVoiceModelMeta(hiId)?.name || "Hindi Voice"
      : "No voice downloaded";

  const modeLabel = config.engineMode === "offline_only" ? "Offline Only" : config.engineMode === "hybrid" ? "Hybrid" : "Cloud AI";
  const modelStatus = isModelLoaded() ? "Loaded" : "Ready on device";

  const rows = [
    { key: "models", icon: Cpu, color: "#10b981", title: "On-Device AI Models", sub: `${config.selectedModelId || "LFM 2.5"} · ${modelStatus}` },
    { key: "voice", icon: Volume2, color: "#a78bfa", title: "Local Voice (TTS) Model", sub: activeVoiceLabel },
    { key: "tuning", icon: Gauge, color: "#38bdf8", title: "Performance & Tuning", sub: "Speed, persona, response length & metrics" },
    { key: "health", icon: Shield, color: "#f59e0b", title: "Lean Core, Habits & Health", sub: "Optional modules, wake words & battery care" },
  ];

  const titles = {
    null: { t: "Offline AI", s: `${modeLabel} · Private on-device assistant` },
    models: { t: "On-Device AI Models", s: "Download, load, delete & test offline models" },
    voice: { t: "Local Voice (TTS)", s: "Downloaded Hindi/English voices & recognition" },
    tuning: { t: "Performance & Tuning", s: "Speed, tone, memory & live telemetry" },
    health: { t: "Lean Core & Health", s: "Optional modules, habits & wake detection" },
  };
  const hdr = titles[String(sub)];

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.inner,
          {
            paddingTop: Math.max(insets.top, 28) + 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable onPress={() => (sub ? setSub(null) : onBack?.())} style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <View style={styles.flexOne}>
            <Text style={[styles.title, { color: theme.text }]}>{hdr.t}</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>{hdr.s}</Text>
          </View>
        </View>

        {sub === null ? (
          <>
            <ModeSwitcherCard
              engineMode={config.engineMode}
              onSelectMode={(engineMode) => handleUpdateConfig({ engineMode })}
              blockedCalls={telemetry.cloudCallsBlocked}
            />
            <View style={[styles.hubList, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {rows.map((r, idx) => {
                const Icon = r.icon;
                return (
                  <View key={r.key}>
                    {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
                    <Pressable onPress={() => { Haptics.selectionAsync(); setSub(r.key); }} style={({ pressed }) => [styles.hubRow, pressed && { opacity: 0.72 }]}>
                      <View style={[styles.iconBadge, { backgroundColor: theme.surfaceSoft }]}><Icon size={18} color={r.color} /></View>
                      <View style={styles.flexOne}>
                        <Text style={[styles.rowTitle, { color: theme.text }]}>{r.title}</Text>
                        <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>{r.sub}</Text>
                      </View>
                      <ChevronRight size={18} color={theme.textMuted} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </>
        ) : null}

        {sub === "models" ? (
          <>
            <ModelManagerCard
              selectedModelId={config.selectedModelId}
              onSelectModel={(selectedModelId) => handleUpdateConfig({ selectedModelId })}
              loadState={telemetry.loadState}
              onStatusChange={() => setTelemetry(getTelemetrySnapshot())}
            />
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Test Offline Assistant</Text>
              <Text style={[styles.cardSub, { color: theme.textMuted }]}>Try "WhatsApp kholo", "scroll down", or any quick question privately on-device.</Text>
              <View style={styles.testRow}>
                <TextInput
                  value={testInput}
                  onChangeText={setTestInput}
                  placeholder="Type a test command…"
                  placeholderTextColor={theme.textMuted}
                  style={[styles.testInput, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
                />
                {testRunning ? (
                  <Pressable onPress={handleStopTest} style={[styles.sendBtn, { backgroundColor: "#ef4444" }]}><Square size={15} color="#fff" fill="#fff" /></Pressable>
                ) : (
                  <>
                    <Pressable onPress={handleMicTest} style={[styles.sendBtn, { backgroundColor: "#10b981" }]}><Mic size={15} color="#041018" /></Pressable>
                    <Pressable onPress={handleRunTest} style={[styles.sendBtn, { backgroundColor: theme.accent }]}><Send size={15} color={theme.accentText} /></Pressable>
                  </>
                )}
              </View>
              {testStream && testRunning ? <Text style={[styles.testOut, { color: theme.accent }]}>{testStream}</Text> : null}
              {testOutput ? <Text style={[styles.testOut, { color: "#10b981" }]}>{testOutput}</Text> : null}
            </View>
          </>
        ) : null}

        {sub === "voice" ? (
          <>
            <LocalVoiceModelsSection
              voiceModels={config.voiceModels}
              onUpdateVoiceModels={(vmPatch) => handleUpdateConfig({ voiceModels: vmPatch })}
            />
            <LocalTtsCard ttsConfig={config.tts} onUpdateTts={(ttsPatch) => handleUpdateConfig({ tts: ttsPatch })} />
          </>
        ) : null}

        {sub === "tuning" ? (
          <>
            <TelemetryCard telemetry={telemetry} />
            <GenerationConfigCard config={config} onUpdate={handleUpdateConfig} />
          </>
        ) : null}

        {sub === "health" ? (
          <>
            <HabitAndCoreCard theme={theme} onStatus={(msg) => setTestOutput(msg)} />
            <ProactiveAlertsCard
              theme={theme}
              streamEnInstalled={Boolean(voiceManifest?.["streaming-zipformer-en-20m"])}
              onEnableStreamEn={() => handleUpdateConfig({ voiceModels: { ...(config.voiceModels || {}), sttModelId: "streaming-zipformer-en-20m", sttLanguage: "en" } })}
              onCleared={() => { setAmbientCount(0); setTestOutput("Personal memory buffer cleared."); }}
            />
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Wake Phrase &amp; Personal Memory</Text>
              <View style={styles.toggleRow}>
                <Text style={[styles.cardSub, { color: theme.text }]}>Listen for "Hey / Hi Flow"</Text>
                <Switch value={Boolean(wakeCfg.wakeGateEnabled)} onValueChange={(v) => updateWakeSettings({ wakeGateEnabled: v }).then(setWakeCfg)} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
              </View>
              <View style={styles.testRow}>
                {["standard", "strict"].map((m) => {
                  const active = wakeCfg.wakeStrictness === m;
                  return (
                    <Pressable key={m} onPress={() => updateWakeSettings({ wakeStrictness: m }).then(setWakeCfg)} style={[styles.modeChip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}>
                      <Text style={[styles.modeChipText, { color: active ? theme.accentText : theme.text }]}>{m === "standard" ? 'Standard (+ "Flow")' : 'Strict ("Hey Flow")'}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.toggleRow}>
                <Text style={[styles.cardSub, { color: theme.text }]}>Save Ambient Context ({ambientCount} items)</Text>
                <Switch value={Boolean(wakeCfg.ambientMemoryEnabled)} onValueChange={(v) => updateWakeSettings({ ambientMemoryEnabled: v }).then(setWakeCfg)} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
              </View>
              <Pressable onPress={() => { clearAmbientBuffer().then(() => setAmbientCount(0)); sendControlFrame({ type: "clear_ambient" }).catch(() => {}); clearAmbientMemoriesApi().catch(() => {}); }} style={[styles.clearBtn, { borderColor: "rgba(239,68,68,0.4)" }]}>
                <Text style={styles.clearBtnText}>Clear Ambient Memory Buffer</Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 2 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 12, marginTop: 1 },
  hubList: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 4 },
  hubRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 },
  iconBadge: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowSub: { fontSize: 12, marginTop: 1 },
  divider: { height: 1, width: "100%" },
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: "700" },
  cardSub: { fontSize: 11.5, lineHeight: 16 },
  testRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  testInput: { flex: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
  sendBtn: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  testOut: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  modeChip: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  modeChipText: { fontSize: 11, fontWeight: "700" },
  clearBtn: { alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1, backgroundColor: "rgba(239,68,68,0.12)" },
  clearBtnText: { fontSize: 11.5, fontWeight: "700", color: "#ef4444" },
});
