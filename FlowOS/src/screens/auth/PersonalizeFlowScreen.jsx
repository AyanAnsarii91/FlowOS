import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, ArrowRight, CheckCircle2, Sparkles } from "lucide-react-native";

import { PERSONALIZE_QUESTIONS } from "../../config/personalizeQuestions";
import { fetchPersonalization, savePersonalization } from "../../services/ai/apiClient";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";

const TOTAL_STEPS = PERSONALIZE_QUESTIONS.length;

export default function PersonalizeFlowScreen({ onBack, onComplete }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchPersonalization()
      .then((res) => { if (active && res?.answers) setAnswers(res.answers); })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const current = PERSONALIZE_QUESTIONS[step];
  const currentVal = String(answers[current?.key] || "");
  const progressPct = Math.round(((step + 1) / TOTAL_STEPS) * 100);

  const setAnswer = (val) => setAnswers((prev) => ({ ...prev, [current.key]: val }));

  const handleFinish = async (finalAnswers = answers) => {
    setSaving(true);
    setError(null);
    try {
      await savePersonalization(finalAnswers);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDone(true);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err?.message || "Could not save personalization.");
    } finally {
      setSaving(false);
    }
  };

  const handleNext = () => {
    Haptics.selectionAsync();
    if (step < TOTAL_STEPS - 1) setStep((s) => s + 1);
    else handleFinish(answers);
  };

  const handleSkip = () => {
    Haptics.selectionAsync();
    if (step < TOTAL_STEPS - 1) setStep((s) => s + 1);
    else handleFinish(answers);
  };

  if (done) {
    return (
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
        <View style={[styles.doneWrap, { paddingHorizontal: horizontalPadding }]}>
          <View style={[styles.doneBadge, { backgroundColor: theme.accentSoft }]}>
            <CheckCircle2 size={42} color={theme.accent} />
          </View>
          <Text style={[styles.doneTitle, { color: theme.text }]}>FlowOS Knows You Now</Text>
          <Text style={[styles.doneSub, { color: theme.textMuted }]}>
            Your preferences, vibe, and goals are saved to your isolated memory profile and prioritized in every reply.
          </Text>
          <Pressable
            onPress={() => { Haptics.selectionAsync(); (onComplete || onBack)?.(); }}
            style={[styles.primaryBtn, { backgroundColor: theme.accent, width: "100%", maxWidth: 280 }]}
          >
            <Text style={[styles.primaryText, { color: theme.accentText }]}>Done</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <View style={[styles.inner, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 18) + 12, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]}>
          <View style={styles.topBar}>
            <Pressable onPress={onBack} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <ArrowLeft size={18} color={theme.text} />
            </Pressable>
            <Text style={[styles.stepText, { color: theme.textMuted }]}>Step {step + 1} of {TOTAL_STEPS}</Text>
            <Pressable onPress={handleSkip}>
              <Text style={[styles.skipText, { color: theme.accent }]}>Skip</Text>
            </Pressable>
          </View>

          <View style={[styles.progressTrack, { backgroundColor: theme.surfaceSoft }]}>
            <View style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: theme.accent }]} />
          </View>

          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={theme.accent} /></View>
          ) : (
            <ScrollView contentContainerStyle={styles.cardScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
                <View style={styles.groupRow}>
                  <Sparkles size={13} color={theme.accent} />
                  <Text style={[styles.groupLabel, { color: theme.accent }]}>{current.group.toUpperCase()}</Text>
                </View>

                <Text style={[styles.question, { color: theme.text }]}>{current.question}</Text>

                {current.chips.length > 0 ? (
                  <View style={styles.chipsWrap}>
                    {current.chips.map((chip) => {
                      const active = currentVal.toLowerCase() === chip.toLowerCase();
                      return (
                        <Pressable
                          key={chip}
                          onPress={() => { Haptics.selectionAsync(); setAnswer(active ? "" : chip); }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? theme.accent : theme.surfaceSoft,
                              borderColor: active ? theme.accent : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>
                            {chip}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                {current.allowCustom ? (
                  <TextInput
                    value={currentVal}
                    onChangeText={setAnswer}
                    placeholder={current.placeholder || "Type your answer..."}
                    placeholderTextColor={theme.textMuted}
                    style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
                  />
                ) : null}
              </View>

              {error ? <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text> : null}
            </ScrollView>
          )}

          <View style={styles.footer}>
            <Pressable
              onPress={() => { Haptics.selectionAsync(); setStep((s) => Math.max(0, s - 1)); }}
              disabled={step === 0 || saving}
              style={[styles.secondaryBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border, opacity: step === 0 ? 0.4 : 1 }]}
            >
              <Text style={[styles.secondaryText, { color: theme.text }]}>Back</Text>
            </Pressable>

            <Pressable onPress={handleNext} disabled={saving} style={[styles.primaryBtn, { backgroundColor: theme.accent, flex: 1 }]}>
              {saving ? (
                <ActivityIndicator size="small" color={theme.accentText} />
              ) : (
                <>
                  <Text style={[styles.primaryText, { color: theme.accentText }]}>
                    {step === TOTAL_STEPS - 1 ? "Save & Finish" : "Next"}
                  </Text>
                  <ArrowRight size={16} color={theme.accentText} />
                </>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { flex: 1, width: "100%", alignSelf: "center" },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stepText: { fontSize: 13, fontWeight: "700", letterSpacing: 0.4 },
  skipText: { fontSize: 14, fontWeight: "700", paddingHorizontal: 4 },
  progressTrack: { height: 5, borderRadius: 4, overflow: "hidden", marginBottom: 20 },
  progressFill: { height: "100%", borderRadius: 4 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  cardScroll: { flexGrow: 1, justifyContent: "center", paddingBottom: 16 },
  card: { borderRadius: 22, borderWidth: 1, padding: 20, gap: 16 },
  groupRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  groupLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.4 },
  question: { fontSize: 22, fontWeight: "700", lineHeight: 29, letterSpacing: -0.3 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  chip: { paddingHorizontal: 16, paddingVertical: 11, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 14, fontWeight: "600" },
  input: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
  errorText: { fontSize: 13, fontWeight: "600", textAlign: "center", marginTop: 12 },
  footer: { flexDirection: "row", gap: 10, paddingTop: 12 },
  secondaryBtn: { paddingHorizontal: 22, paddingVertical: 15, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  secondaryText: { fontSize: 15, fontWeight: "600" },
  primaryBtn: { flexDirection: "row", gap: 8, paddingVertical: 15, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  primaryText: { fontSize: 15, fontWeight: "700" },
  doneWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  doneBadge: { width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center" },
  doneTitle: { fontSize: 26, fontWeight: "700", textAlign: "center" },
  doneSub: { fontSize: 14, lineHeight: 20, textAlign: "center", maxWidth: 320, marginBottom: 8 },
});
