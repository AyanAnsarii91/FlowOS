import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Check, RotateCcw } from "lucide-react-native";

import { fetchPersonalization, savePersonalization } from "../../services/ai/apiClient";
import {
  DEFAULT_COMPANION_PROFILE,
  getCompanionProfileSync,
  hydrateCompanionProfile,
  resetCompanionProfile,
  saveCompanionProfile,
} from "../../services/personalization/companionProfileStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";

const LANG_OPTIONS = [
  { key: "hinglish", label: "Hinglish" },
  { key: "english", label: "English" },
  { key: "auto", label: "Auto" },
];
const DEPTH_OPTIONS = [
  { key: "concise", label: "Concise" },
  { key: "adaptive", label: "Adaptive" },
  { key: "detailed", label: "Detailed" },
];
const TONE_OPTIONS = [
  { key: "warm_peer", label: "Warm Peer" },
  { key: "calm_mentor", label: "Calm Mentor" },
  { key: "sharp_minimal", label: "Sharp Minimal" },
];
const PROACTIVE_OPTIONS = [
  { key: "off", label: "Off" },
  { key: "subtle", label: "Subtle" },
  { key: "balanced", label: "Balanced" },
];
const INTEREST_TAGS = ["AI/ML", "Coding", "English", "Science", "Astronomy", "Fitness", "Finance", "Design"];

/**
 * Clean single-screen Companion Preferences editor (replaces the repetitive 18-step quiz).
 * Saves locally FIRST (atomic onboardingCompleted=true) and syncs to backend profile memory.
 */
export default function PersonalizeFlowScreen({ onBack, onComplete }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [form, setForm] = useState(() => getCompanionProfileSync());
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    hydrateCompanionProfile({
      remoteFetchFn: async () => {
        const res = await fetchPersonalization();
        return res?.answers ? { ...res.answers, displayName: res.answers.nickname || res.answers.displayName || "" } : null;
      },
    }).then(setForm).catch(() => {});
  }, []);

  const toggleInterest = (tag) => {
    Haptics.selectionAsync();
    setForm((prev) => {
      const exists = prev.interests.includes(tag);
      return {
        ...prev,
        interests: exists ? prev.interests.filter((t) => t !== tag) : [...prev.interests, tag].slice(0, 8),
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg("");
    try {
      const res = await saveCompanionProfile(form, {
        remoteSaveFn: (profile) =>
          savePersonalization({
            nickname: profile.displayName,
            language: profile.languageStyle,
            reply_length: profile.defaultDepth,
            tone: profile.tone,
            hobbies: profile.interests.join(", "),
            goal: profile.goals,
            onboardingCompleted: true,
            updatedAt: profile.updatedAt,
          }),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStatusMsg(res.synced ? "Saved & synced!" : "Saved locally (offline).");
      setTimeout(() => { (onComplete || onBack)?.(); }, 550);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setStatusMsg(err?.message || "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    Haptics.selectionAsync();
    const fresh = await resetCompanionProfile();
    setForm({ ...DEFAULT_COMPANION_PROFILE, ...fresh });
    setStatusMsg("Reset to defaults.");
  };

  const renderSegment = (options, selected, onPick) => (
    <View style={styles.segRow}>
      {options.map((opt) => {
        const active = selected === opt.key;
        return (
          <Pressable
            key={opt.key}
            onPress={() => { Haptics.selectionAsync(); onPick(opt.key); }}
            style={[
              styles.segBtn,
              {
                backgroundColor: active ? theme.accent : theme.surfaceSoft,
                borderColor: active ? theme.accent : theme.border,
              },
            ]}
          >
            <Text style={[styles.segText, { color: active ? theme.accentText : theme.text }]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.inner,
            {
              paddingTop: Math.max(insets.top, 28) + 12,
              paddingBottom: Math.max(insets.bottom, 16) + 32,
              paddingHorizontal: horizontalPadding,
              maxWidth: contentMaxWidth,
            },
          ]}
        >
          <View style={styles.topBar}>
            <Pressable onPress={onBack} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <ArrowLeft size={18} color={theme.text} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>Personalize FlowOS</Text>
              <Text style={[styles.sub, { color: theme.textMuted }]}>Tone, depth, interests &amp; quiet hours</Text>
            </View>
            <Pressable onPress={handleReset} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <RotateCcw size={16} color={theme.textMuted} />
            </Pressable>
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.textMuted }]}>DISPLAY NAME</Text>
            <TextInput
              value={form.displayName}
              onChangeText={(v) => setForm((p) => ({ ...p, displayName: v }))}
              placeholder="What should FlowOS call you?"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
            />

            <Text style={[styles.label, { color: theme.textMuted }]}>LANGUAGE STYLE</Text>
            {renderSegment(LANG_OPTIONS, form.languageStyle, (v) => setForm((p) => ({ ...p, languageStyle: v })))}

            <Text style={[styles.label, { color: theme.textMuted }]}>RESPONSE DEPTH</Text>
            {renderSegment(DEPTH_OPTIONS, form.defaultDepth, (v) => setForm((p) => ({ ...p, defaultDepth: v })))}

            <Text style={[styles.label, { color: theme.textMuted }]}>COMPANION TONE</Text>
            {renderSegment(TONE_OPTIONS, form.tone, (v) => setForm((p) => ({ ...p, tone: v })))}
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.textMuted }]}>INTERESTS</Text>
            <View style={styles.chipWrap}>
              {INTEREST_TAGS.map((tag) => {
                const active = form.interests.includes(tag);
                return (
                  <Pressable
                    key={tag}
                    onPress={() => toggleInterest(tag)}
                    style={[
                      styles.chip,
                      { backgroundColor: active ? theme.accentSoft : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? theme.accent : theme.text }]}>{tag}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { color: theme.textMuted }]}>CURRENT GOAL</Text>
            <TextInput
              value={form.goals}
              onChangeText={(v) => setForm((p) => ({ ...p, goals: v }))}
              placeholder="e.g., Master Android & AI agents"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
            />
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.textMuted }]}>PROACTIVE NUDGES</Text>
            {renderSegment(PROACTIVE_OPTIONS, form.proactiveLevel, (v) => setForm((p) => ({ ...p, proactiveLevel: v })))}

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.switchTitle, { color: theme.text }]}>Quiet Hours (11 PM – 7 AM)</Text>
                <Text style={[styles.sub, { color: theme.textMuted }]}>Mute proactive habit/check-in nudges overnight</Text>
              </View>
              <Switch
                value={Boolean(form.quietHours?.enabled)}
                onValueChange={(v) => setForm((p) => ({ ...p, quietHours: { ...p.quietHours, enabled: v } }))}
                trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
                thumbColor="#fff"
              />
            </View>
          </View>

          {statusMsg ? <Text style={[styles.statusText, { color: theme.accent }]}>{statusMsg}</Text> : null}

          <Pressable
            onPress={handleSave}
            disabled={saving}
            style={[styles.saveBtn, { backgroundColor: theme.accent, opacity: saving ? 0.7 : 1 }]}
          >
            <Check size={17} color={theme.accentText} strokeWidth={2.5} />
            <Text style={[styles.saveText, { color: theme.accentText }]}>
              {saving ? "Saving…" : "Save Preferences"}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center", gap: 12 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 4 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 11.5, marginTop: 1 },
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  label: { fontSize: 10.5, fontWeight: "700", letterSpacing: 1.2, marginTop: 2 },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5 },
  segRow: { flexDirection: "row", gap: 6 },
  segBtn: { flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: 11, borderWidth: 1 },
  segText: { fontSize: 11.5, fontWeight: "700" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 12, fontWeight: "600" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 4 },
  switchTitle: { fontSize: 13, fontWeight: "600" },
  statusText: { fontSize: 12, fontWeight: "700", textAlign: "center" },
  saveBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 14, paddingVertical: 13, marginTop: 4 },
  saveText: { fontSize: 14, fontWeight: "700" },
});
