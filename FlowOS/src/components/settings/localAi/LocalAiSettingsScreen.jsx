import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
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
} from "../../../services/offline/core/offlineModeStore";
import {
  getTelemetrySnapshot,
  subscribeTelemetry,
} from "../../../services/offline/core/localTelemetry";
import { runOfflineTurn, stopAllOfflineOutput } from "../../../services/offline/core/offlineRouter";
import { listenOnceOffline, stopOfflineStt, getOfflineSttStatus } from "../../../services/offline/voice/localSttService";
import { isModelLoaded } from "../../../services/offline/llm/litertManager";
import { getVoiceManifest, getVoiceModelMeta } from "../../../services/offline/sherpa/localVoiceModelManager";
import {
  getWakeSettingsSync,
  hydrateWakeSettings,
  updateWakeSettings,
} from "../../../services/wake/wakeSessionController";
import {
  clearAmbientBuffer,
  getAmbientBufferCount,
} from "../../../services/wake/ambientMemoryBuffer";
import { clearAmbientMemoriesApi } from "../../../services/ai/apiClient";
import { sendControlFrame } from "../../../services/native/voice/voiceService";
import ModeSwitcherCard from "./cards/ModeSwitcherCard";
import ModelManagerCard from "./cards/ModelManagerCard";
import GenerationConfigCard from "./cards/GenerationConfigCard";
import LocalTtsCard from "./cards/LocalTtsCard";
import LocalVoiceModelsSection from "./LocalVoiceModelsSection";
import ProactiveAlertsCard from "./ProactiveAlertsCard";
import HabitAndCoreCard from "./HabitAndCoreCard";
import TelemetryCard from "./cards/TelemetryCard";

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
  const [voiceManifest, setVoiceManifest] = useState({});
  const [wakeCfg, setWakeCfg] = useState(() => getWakeSettingsSync());
  const [ambientCount, setAmbientCount] = useState(0);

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
          <Text style={[styles.cardTitle, { color: theme.text }]}>Active Offline Stack</Text>
          <Text style={[styles.cardSub, { color: theme.textMuted }]}>
            LLM: {config.selectedModelId || "lfm2.5-1.2b-instruct"} ({isModelLoaded() ? "Loaded" : "Unloaded"})
          </Text>
          {(() => {
            const hiId = config.voiceModels?.hindiVoiceId || "hi_IN-rohan-medium";
            const enId = config.voiceModels?.englishVoiceId || "en_US-ryan-medium";
            const hiOk = Boolean(voiceManifest?.[hiId]);
            const enOk = Boolean(voiceManifest?.[enId]);
            const hiLbl = hiOk ? getVoiceModelMeta(hiId)?.name || hiId : "Not downloaded";
            const enLbl = enOk ? getVoiceModelMeta(enId)?.name || enId : (hiOk ? "Not downloaded (using Hindi)" : "Not downloaded");
            const sttLang = config.voiceModels?.sttLanguage || "auto";
            const sttId = config.voiceModels?.sttModelId || "whisper-tiny";
            const streamOk = Boolean(voiceManifest?.["streaming-zipformer-en-20m"]);
            const sttInstalled = Boolean(voiceManifest?.[sttId]);
            const sttStatus = getOfflineSttStatus();
            const sttLbl = streamOk && sttLang === "en"
              ? "Live Streaming (EN · Fast)"
              : sttInstalled && sttStatus.engine === "sherpa_whisper"
                ? `Whisper (${sttId === "streaming-zipformer-en-20m" ? "whisper-tiny" : sttId}) · Batch (${sttLang.toUpperCase()})`
                : streamOk && sttLang !== "hi"
                  ? "Live Streaming (EN · Fast)"
                  : sttStatus.engine === "android_offline_stt"
                    ? "Android Offline Backup"
                    : "Unavailable";
            return (
              <>
                <Text style={[styles.cardSub, { color: theme.textMuted }]}>
                  TTS: Hindi: {hiLbl} · English: {enLbl}
                </Text>
                <Text style={[styles.cardSub, { color: theme.textMuted }]}>
                  STT: {sttLbl}
                </Text>
              </>
            );
          })()}
        </View>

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

        <ProactiveAlertsCard
          theme={theme}
          streamEnInstalled={Boolean(voiceManifest?.["streaming-zipformer-en-20m"])}
          onEnableStreamEn={() =>
            handleUpdateConfig({
              voiceModels: {
                ...(config.voiceModels || {}),
                sttModelId: "streaming-zipformer-en-20m",
                sttLanguage: "en",
              },
            })
          }
          onCleared={() => {
            setAmbientCount(0);
            setTestOutput("Promises & ambient buffer cleared (local + cloud).");
          }}
        />

        <HabitAndCoreCard theme={theme} onStatus={(msg) => setTestOutput(msg)} />

        <LocalTtsCard
          ttsConfig={config.tts}
          onUpdateTts={(ttsPatch) => handleUpdateConfig({ tts: ttsPatch })}
        />

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Wake Gate &amp; Ambient Context (RAG)</Text>
          <View style={styles.toggleRow}>
            <Text style={[styles.cardSub, { color: theme.text }]}>Wake Gate ("Hey / Hi Flow")</Text>
            <Switch
              value={Boolean(wakeCfg.wakeGateEnabled)}
              onValueChange={(v) => updateWakeSettings({ wakeGateEnabled: v }).then(setWakeCfg)}
              trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
              thumbColor="#fff"
            />
          </View>
          <View style={styles.testRow}>
            {["standard", "strict"].map((mode) => {
              const active = wakeCfg.wakeStrictness === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => updateWakeSettings({ wakeStrictness: mode }).then(setWakeCfg)}
                  style={[styles.modeChip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
                >
                  <Text style={[styles.modeChipText, { color: active ? theme.accentText : theme.text }]}>
                    {mode === "standard" ? 'Standard (+ "Flow")' : 'Strict ("Hey/Hi Flow & OS")'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.toggleRow}>
            <Text style={[styles.cardSub, { color: theme.text }]}>Dynamic Session Greeting</Text>
            <Switch
              value={Boolean(wakeCfg.sessionGreetingEnabled)}
              onValueChange={(v) => updateWakeSettings({ sessionGreetingEnabled: v }).then(setWakeCfg)}
              trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
              thumbColor="#fff"
            />
          </View>
          <View style={styles.toggleRow}>
            <Text style={[styles.cardSub, { color: theme.text }]}>Ambient Context Memory ({ambientCount} saved)</Text>
            <Switch
              value={Boolean(wakeCfg.ambientMemoryEnabled)}
              onValueChange={(v) => updateWakeSettings({ ambientMemoryEnabled: v }).then(setWakeCfg)}
              trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
              thumbColor="#fff"
            />
          </View>
          <Pressable
            onPress={() => {
              clearAmbientBuffer().then(() => setAmbientCount(0));
              sendControlFrame({ type: "clear_ambient" }).catch(() => {});
              clearAmbientMemoriesApi().catch(() => {});
              setTestOutput("Ambient buffer cleared (local + cloud).");
            }}
            style={[styles.clearBtn, { borderColor: "rgba(239,68,68,0.4)" }]}
          >
            <Text style={styles.clearBtnText}>Clear Ambient Buffer (Local + Cloud)</Text>
          </Pressable>
        </View>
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
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  modeChip: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  modeChipText: { fontSize: 11, fontWeight: "700" },
  clearBtn: { alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1, backgroundColor: "rgba(239,68,68,0.12)" },
  clearBtnText: { fontSize: 11.5, fontWeight: "700", color: "#ef4444" },
});
