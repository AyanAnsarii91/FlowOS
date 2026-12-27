import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Sliders, Zap } from "lucide-react-native";

import { useAppTheme } from "../../../../store/useThemeStore";
import { benchmarkCpuVsGpu } from "../../../../services/offline/llm/litertManager";
import { getBackendBenchmark, getGpuGuardNotice } from "../../../../services/offline/llm/llmBackendGuard";

const BACKENDS = [
  { id: "auto", label: "AUTO" },
  { id: "cpu", label: "CPU" },
  { id: "gpu", label: "GPU (OpenCL)" },
];
const PERSONAS = ["concise", "friendly", "coder"];
const CONTEXTS = [1024, 2048, 4096];
const MAX_TOKENS = [28, 40, 60, 80];

function StepperRow({ label, value, onDec, onInc, theme }) {
  return (
    <View style={styles.stepRow}>
      <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
      <View style={styles.stepBtns}>
        <Pressable onPress={onDec} style={[styles.stepBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
          <Text style={[styles.stepGlyph, { color: theme.text }]}>−</Text>
        </Pressable>
        <Text style={[styles.stepVal, { color: theme.text }]}>{value}</Text>
        <Pressable onPress={onInc} style={[styles.stepBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
          <Text style={[styles.stepGlyph, { color: theme.text }]}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function GenerationConfigCard({ config, onUpdate }) {
  const { theme } = useAppTheme();
  const [benching, setBenching] = useState(false);
  const [benchMsg, setBenchMsg] = useState("");
  const guardNotice = getGpuGuardNotice();

  useEffect(() => {
    getBackendBenchmark(config.selectedModelId).then((b) => {
      if (b?.winner) {
        const c = b.cpu?.tokPerSec ?? 0;
        const g = b.gpu?.ok ? (b.gpu?.tokPerSec ?? 0) : "n/a";
        setBenchMsg(`Winner: ${b.winner.toUpperCase()} · CPU ${c} t/s · GPU ${g}${typeof g === "number" ? " t/s" : ""}`);
      }
    }).catch(() => {});
  }, [config.selectedModelId]);

  const updateField = (patch) => {
    Haptics.selectionAsync();
    onUpdate?.(patch);
  };

  const handleBenchmark = async () => {
    if (benching) return;
    Haptics.selectionAsync();
    setBenching(true);
    setBenchMsg("Starting CPU vs GPU benchmark…");
    try {
      const res = await benchmarkCpuVsGpu((msg) => setBenchMsg(msg));
      const c = res?.cpu?.tokPerSec ?? 0;
      const g = res?.gpu?.ok ? `${res.gpu.tokPerSec} t/s` : (res?.gpu?.fallback ? `fallback→${res.gpu.fallback}` : "failed");
      setBenchMsg(`Winner: ${String(res?.winner || "cpu").toUpperCase()} · CPU ${c} t/s (ttft ${res?.cpu?.ttftMs || 0}ms) · GPU ${g}`);
    } catch (err) {
      setBenchMsg(`Benchmark failed: ${err?.message || "error"}`);
    } finally {
      setBenching(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Sliders size={16} color={theme.accent} />
        <Text style={[styles.title, { color: theme.text }]}>Generation & Engine Tuning</Text>
      </View>

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>BACKEND</Text>
      <View style={styles.chipRow}>
        {BACKENDS.map((b) => {
          const active = config.backend === b.id;
          return (
            <Pressable
              key={b.id}
              onPress={() => updateField({ backend: b.id })}
              style={[styles.chip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
            >
              <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>{b.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {guardNotice ? (
        <Text style={[styles.benchText, { color: "#f59e0b" }]}>{guardNotice}</Text>
      ) : null}

      <Pressable
        onPress={handleBenchmark}
        disabled={benching}
        style={[styles.benchBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border, opacity: benching ? 0.65 : 1 }]}
      >
        {benching ? <ActivityIndicator size="small" color={theme.accent} /> : <Zap size={13} color={theme.accent} />}
        <Text style={[styles.chipText, { color: theme.accent }]}>
          {benching ? "Benchmarking…" : "Benchmark CPU vs GPU"}
        </Text>
      </Pressable>
      {benchMsg ? <Text style={[styles.benchText, { color: theme.textMuted }]}>{benchMsg}</Text> : null}

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>PERSONA</Text>
      <View style={styles.chipRow}>
        {PERSONAS.map((p) => {
          const active = config.personaStyle === p;
          return (
            <Pressable
              key={p}
              onPress={() => updateField({ personaStyle: p })}
              style={[styles.chip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
            >
              <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>{p}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>CONTEXT LENGTH / MAX TOKENS</Text>
      <View style={styles.chipRow}>
        {CONTEXTS.map((c) => {
          const active = config.contextLength === c;
          return (
            <Pressable key={c} onPress={() => updateField({ contextLength: c })} style={[styles.chip, { backgroundColor: active ? theme.accentSoft : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}>
              <Text style={[styles.chipText, { color: active ? theme.accent : theme.textMuted }]}>{c}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.chipRow}>
        {MAX_TOKENS.map((t) => {
          const active = config.maxTokens === t;
          return (
            <Pressable key={t} onPress={() => updateField({ maxTokens: t })} style={[styles.chip, { backgroundColor: active ? theme.accentSoft : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}>
              <Text style={[styles.chipText, { color: active ? theme.accent : theme.textMuted }]}>{t} tok</Text>
            </Pressable>
          );
        })}
      </View>

      <StepperRow
        label="Temperature"
        value={Number(config.temperature).toFixed(1)}
        theme={theme}
        onDec={() => updateField({ temperature: Math.max(0, Number((config.temperature - 0.1).toFixed(1))) })}
        onInc={() => updateField({ temperature: Math.min(1.5, Number((config.temperature + 0.1).toFixed(1))) })}
      />
      <StepperRow
        label="Top-K"
        value={config.topK}
        theme={theme}
        onDec={() => updateField({ topK: Math.max(5, config.topK - 5) })}
        onInc={() => updateField({ topK: Math.min(100, config.topK + 5) })}
      />
      <StepperRow
        label="Top-P"
        value={Number(config.topP).toFixed(2)}
        theme={theme}
        onDec={() => updateField({ topP: Math.max(0.1, Number((config.topP - 0.05).toFixed(2))) })}
        onInc={() => updateField({ topP: Math.min(1.0, Number((config.topP + 0.05).toFixed(2))) })}
      />
      <StepperRow
        label="CPU Threads"
        value={config.numThreads}
        theme={theme}
        onDec={() => updateField({ numThreads: Math.max(1, config.numThreads - 1) })}
        onInc={() => updateField({ numThreads: Math.min(8, config.numThreads + 1) })}
      />

      <View style={styles.switchRow}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Auto-load when offline</Text>
        <Switch
          value={Boolean(config.autoLoadOnOffline)}
          onValueChange={(v) => updateField({ autoLoadOnOffline: v })}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#fff"
        />
      </View>

      <Text style={[styles.miniLabel, { color: theme.textMuted }]}>SYSTEM PROMPT OVERRIDE (OPTIONAL)</Text>
      <TextInput
        value={config.systemPromptOverride || ""}
        onChangeText={(txt) => onUpdate?.({ systemPromptOverride: txt })}
        placeholder="Leave blank for default FlowOS Hinglish prompt"
        placeholderTextColor={theme.textMuted}
        multiline
        style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 9 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 14, fontWeight: "700" },
  miniLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.1, marginTop: 4 },
  chipRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { flex: 1, minWidth: 64, alignItems: "center", paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  chipText: { fontSize: 11.5, fontWeight: "700" },
  stepRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { fontSize: 12.5, fontWeight: "600" },
  stepBtns: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: { width: 30, height: 30, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stepGlyph: { fontSize: 16, fontWeight: "700" },
  stepVal: { minWidth: 36, textAlign: "center", fontSize: 12.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  benchBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  benchText: { fontSize: 11, fontWeight: "600", lineHeight: 15 },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, fontSize: 12, minHeight: 54, textAlignVertical: "top" },
});
