import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowRight, Sparkles } from "lucide-react-native";

import { useSessionStore } from "../../store/useSessionStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";

const MAX_WORDS = 300;
const countWords = (text) =>
  String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

export default function OnboardingScreen() {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();
  const completeSetup = useSessionStore((s) => s.completeSetup);

  const [step, setStep] = useState(1);
  const [userName, setUserName] = useState("");
  const [companionName, setCompanionName] = useState("Flow");
  const [personalContext, setPersonalContext] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const wordCount = countWords(personalContext);
  const isOverLimit = wordCount > MAX_WORDS;

  const handleNext = () => {
    Haptics.selectionAsync();
    setStep(2);
  };

  const handleFinish = async (skipContext = false) => {
    if (!skipContext && isOverLimit) return;
    setSubmitting(true);
    await completeSetup({
      userName,
      companionName: companionName.trim() || "Flow",
      personalContext: skipContext ? "" : personalContext,
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setSubmitting(false);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flexOne}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: insets.top + 32,
              paddingBottom: Math.max(insets.bottom, 20) + 16,
              paddingHorizontal: horizontalPadding,
              maxWidth: contentMaxWidth,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topMeta}>
            <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}>
              <Sparkles size={20} color={theme.accent} />
            </View>
            <Text style={[styles.stepPill, { color: theme.accent }]}>
              STEP {step} OF 2
            </Text>
          </View>

          <Text style={[styles.title, { color: theme.text }]}>
            {step === 1 ? "Set Up Your Companion" : "Tell Us About You"}
          </Text>
          <Text style={[styles.subtitle, { color: theme.textMuted }]}>
            {step === 1
              ? "Personalize how your proactive voice companion greets and identifies you."
              : "Add a short 200–300 word context bio so conflict alerts stay tailored to your life."}
          </Text>

          {step === 1 ? (
            <View style={styles.form}>
              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Your Name
                </Text>
                <TextInput
                  value={userName}
                  onChangeText={setUserName}
                  placeholder="e.g. Ayan"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    {
                      color: theme.text,
                      backgroundColor: theme.surface,
                      borderColor: theme.borderStrong,
                    },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Companion Name
                </Text>
                <TextInput
                  value={companionName}
                  onChangeText={setCompanionName}
                  placeholder="Flow"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    {
                      color: theme.text,
                      backgroundColor: theme.surface,
                      borderColor: theme.borderStrong,
                    },
                  ]}
                />
              </View>

              <Pressable
                onPress={handleNext}
                style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
              >
                <Text style={[styles.primaryText, { color: theme.accentText }]}>
                  Continue
                </Text>
                <ArrowRight size={17} color={theme.accentText} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <View style={styles.field}>
                <View style={styles.labelRow}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>
                    Core Personal Context
                  </Text>
                  <Text
                    style={[
                      styles.wordCount,
                      { color: isOverLimit ? theme.danger : theme.textMuted },
                    ]}
                  >
                    {wordCount} / {MAX_WORDS} words
                  </Text>
                </View>

                <TextInput
                  value={personalContext}
                  onChangeText={setPersonalContext}
                  multiline
                  textAlignVertical="top"
                  placeholder="Share your daily schedule, hobbies (e.g. cricket at 4 PM), study/work focus hours, and key priorities..."
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.textArea,
                    {
                      color: theme.text,
                      backgroundColor: theme.surface,
                      borderColor: isOverLimit ? theme.danger : theme.borderStrong,
                    },
                  ]}
                />
              </View>

              <View style={styles.buttonRow}>
                <Pressable
                  onPress={() => handleFinish(true)}
                  disabled={submitting}
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: theme.surfaceSoft, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.secondaryText, { color: theme.text }]}>
                    Skip
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => handleFinish(false)}
                  disabled={submitting || isOverLimit}
                  style={[
                    styles.primaryBtn,
                    styles.flexOne,
                    {
                      backgroundColor: theme.accent,
                      opacity: submitting || isOverLimit ? 0.65 : 1,
                    },
                  ]}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color={theme.accentText} />
                  ) : (
                    <Text style={[styles.primaryText, { color: theme.accentText }]}>
                      Finish
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  content: { flexGrow: 1, width: "100%", alignSelf: "center", justifyContent: "center" },
  topMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  stepPill: { fontSize: 11, fontWeight: "700", letterSpacing: 1.8 },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 8, marginBottom: 28 },
  form: { gap: 18 },
  field: { gap: 8 },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: { fontSize: 13, fontWeight: "600" },
  wordCount: { fontSize: 12, fontWeight: "600" },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
  },
  textArea: {
    minHeight: 165,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    fontSize: 14,
    lineHeight: 20,
  },
  buttonRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 15,
    borderRadius: 999,
  },
  primaryText: { fontSize: 15, fontWeight: "700" },
  secondaryBtn: {
    paddingHorizontal: 22,
    paddingVertical: 15,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { fontSize: 15, fontWeight: "600" },
});
