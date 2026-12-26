import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Mic, Send, Square } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useResponsive } from "../../../utils/responsive";
import {
  getLocalConfigSync,
  hydrateLocalConfig,
  subscribeLocalConfig,
  updateLocalConfig,
} from "../../../services/offline/offlineModeStore";
import {
  getTelemetrySnapshot,
  subscribeTelemetry,
} from "../../../services/offline/localTelemetry";
import { runOfflineTurn, stopAllOfflineOutput } from "../../../services/offline/offlineRouter";
import { listenOnceOffline, stopOfflineStt } from "../../../services/offline/localSttService";
import ModeSwitcherCard from "./ModeSwitcherCard";
import ModelManagerCard from "./ModelManagerCard";
import GenerationConfigCard from "./GenerationConfigCard";
import LocalTtsCard from "./LocalTtsCard";
import LocalVoiceModelsSection from "./LocalVoiceModelsSection";
import TelemetryCard from "./TelemetryCard";

export default function LocalAiSettingsScreen({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [config, setConfig] = useState(getLocalConfigSync());
  const [telemetry, setTelemetry] = useState(getTelemetrySnapshot());
  const [testInput, setTestInput] = useState("WhatsApp kholo");
  const [testRunning, setTestRunning] = useState(false);
  const [testOutput, setTestOutput] = useState("");
  const [testStream, setTestStream] = useState("");

  useEffect(() => {
    hydrateLocalConfig().then(setConfig).catch(() => {});
    const unsubCfg = subscribeLocalConfig(setConfig);
    const unsubTel = subscribeTelemetry(setTelemetry);
    return () => {
      unsubCfg?.();
      unsubTel?.();
    };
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
      const res = await runOfflineTurn(prompt, {
        speak: true,
        onToken: (tok) => setTestStream((prev) => prev + tok),
      });
      setTestOutput(
        `[${res.source}] ${res.reply || "(action executed)"} · ${res.totalMs}ms · cloud_calls=0`
      );
    } catch (err) {
      setTestOutput(`Error: ${err?.message || "Failed to run local turn."}`);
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
      if (!stt.ok || !stt.text) {
        setTestOutput(`Offline mic: ${stt.reason || "no speech detected"}`);
        return;
      }
      setTestInput(stt.text);
      const res = await runOfflineTurn(stt.text, {
        sttMs: stt.sttMs,
        speak: true,
        onToken: (tok) => setTestStream((prev) => prev + tok),
      });
      setTestOutput(
        `[${res.source}] "${stt.text}" -> ${res.reply || "(action executed)"} · stt ${stt.sttMs}ms · total ${res.totalMs}ms · gemini_calls=0`
      );
    } catch (err) {
      setTestOutput(`Error: ${err?.message || "Offline mic turn failed."}`);
    } finally {
      setTestRunning(false);
    }
  };

  const handleStopTest = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await stopOfflineStt();
    await stopAllOfflineOutput(true);
    setTestRunning(false);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.inner,
          {
            paddingTop: insets.top + 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={onBack}
            style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <View style={styles.flexOne}>
            <Text style={[styles.title, { color: theme.text }]}>Offline Local AI</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>
              LiteRT-LM · Local TTS · Zero-Gemini Air-Gap
            </Text>
          </View>
        </View>

        <ModeSwitcherCard
          engineMode={config.engineMode}
          onSelectMode={(engineMode) => handleUpdateConfig({ engineMode })}
          blockedCalls={telemetry.cloudCallsBlocked}
        />

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Run Zero-Gemini Offline Test</Text>
          <Text style={[styles.cardSub, { color: theme.textMuted }]}>
            Try "WhatsApp kholo", "scroll down", or any Hinglish question (cloud_calls=0).
          </Text>
          <View style={styles.testRow}>
            <TextInput
              value={testInput}
              onChangeText={setTestInput}
              placeholder="Type a local test command…"
              placeholderTextColor={theme.textMuted}
              style={[styles.testInput, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
            />
            {testRunning ? (
              <Pressable onPress={handleStopTest} style={[styles.sendBtn, { backgroundColor: "#ef4444" }]}>
                <Square size={15} color="#fff" fill="#fff" />
              </Pressable>
            ) : (
              <>
                <Pressable onPress={handleMicTest} style={[styles.sendBtn, { backgroundColor: "#10b981" }]}>
                  <Mic size={15} color="#041018" />
                </Pressable>
                <Pressable onPress={handleRunTest} style={[styles.sendBtn, { backgroundColor: theme.accent }]}>
                  <Send size={15} color={theme.accentText} />
                </Pressable>
              </>
            )}
          </View>
          {testStream && testRunning ? (
            <Text style={[styles.testOut, { color: theme.accent }]}>{testStream}</Text>
          ) : null}
          {testOutput ? (
            <Text style={[styles.testOut, { color: "#10b981" }]}>{testOutput}</Text>
          ) : null}
        </View>

        <ModelManagerCard
          selectedModelId={config.selectedModelId}
          onSelectModel={(selectedModelId) => handleUpdateConfig({ selectedModelId })}
          loadState={telemetry.loadState}
          onStatusChange={() => setTelemetry(getTelemetrySnapshot())}
        />

        <TelemetryCard telemetry={telemetry} />

        <GenerationConfigCard config={config} onUpdate={handleUpdateConfig} />

        <LocalVoiceModelsSection
          voiceModels={config.voiceModels}
          onUpdateVoiceModels={(vmPatch) => handleUpdateConfig({ voiceModels: vmPatch })}
        />

        <LocalTtsCard
          ttsConfig={config.tts}
          onUpdateTts={(ttsPatch) => handleUpdateConfig({ tts: ttsPatch })}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 4 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 12, marginTop: 1 },
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: "700" },
  cardSub: { fontSize: 11.5, lineHeight: 16 },
  testRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  testInput: { flex: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
  sendBtn: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  testOut: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
});
