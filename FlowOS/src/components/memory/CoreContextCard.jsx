import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Edit3, Sparkles, X } from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";

const MAX_WORDS = 300;
const countWords = (text) =>
  String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

export default function CoreContextCard({
  userName,
  companionName = "Flow",
  personalContext,
  onSave,
}) {
  const { theme } = useAppTheme();
  const [modalVisible, setModalVisible] = useState(false);
  const [draft, setDraft] = useState(personalContext || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const currentWords = countWords(personalContext);
  const draftWords = countWords(draft);

  const openEditor = () => {
    Haptics.selectionAsync();
    setDraft(personalContext || "");
    setError(null);
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (draftWords > MAX_WORDS) {
      setError(`Keep your Core Context within ${MAX_WORDS} words.`);
      return;
    }

    setSaving(true);
    setError(null);
    const result = await onSave(draft);
    setSaving(false);

    if (result?.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setModalVisible(false);
    } else {
      setError(result?.error || "Saved locally, but cloud sync failed.");
    }
  };

  return (
    <>
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.surfaceStrong,
            borderColor: theme.accentSoft,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.titleWrap}>
            <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}>
              <Sparkles size={14} color={theme.accent} />
            </View>
            <View>
              <Text style={[styles.title, { color: theme.text }]}>
                Core Context
              </Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {userName ? `${userName} → ${companionName}` : companionName} ·{" "}
                {currentWords} / {MAX_WORDS} words
              </Text>
            </View>
          </View>

          <Pressable
            onPress={openEditor}
            style={[
              styles.editBtn,
              { backgroundColor: theme.surfaceSoft, borderColor: theme.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Edit Core Context"
          >
            <Edit3 size={13} color={theme.text} />
            <Text style={[styles.editText, { color: theme.text }]}>Edit</Text>
          </Pressable>
        </View>

        <Text
          style={[
            styles.body,
            { color: personalContext ? theme.textSecondary : theme.textMuted },
          ]}
          numberOfLines={3}
        >
          {personalContext ||
            "Add a short 200–300 word bio so Flow remembers your goals, schedule, and preferences."}
        </Text>
      </View>

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.backdrop}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.bg, borderColor: theme.borderStrong },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Update Core Context
              </Text>
              <Pressable onPress={() => setModalVisible(false)}>
                <X size={20} color={theme.textMuted} />
              </Pressable>
            </View>

            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              textAlignVertical="top"
              placeholder="Describe your routines, goals, key people, and preferences..."
              placeholderTextColor={theme.textMuted}
              style={[
                styles.input,
                {
                  color: theme.text,
                  backgroundColor: theme.surface,
                  borderColor: draftWords > MAX_WORDS ? theme.danger : theme.border,
                },
              ]}
            />

            <View style={styles.counterRow}>
              <Text
                style={[
                  styles.counterText,
                  { color: draftWords > MAX_WORDS ? theme.danger : theme.textMuted },
                ]}
              >
                {draftWords} / {MAX_WORDS} words
              </Text>
              <Text style={[styles.syncHint, { color: theme.textMuted }]}>
                Syncs as preference memory
              </Text>
            </View>

            {error ? (
              <Text style={[styles.errorText, { color: theme.danger }]}>
                {error}
              </Text>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setModalVisible(false)}
                style={[
                  styles.actionBtn,
                  { backgroundColor: theme.surfaceSoft, borderColor: theme.border },
                ]}
              >
                <Text style={[styles.cancelText, { color: theme.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                disabled={saving}
                style={[styles.actionBtn, { backgroundColor: theme.accent }]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={theme.accentText} />
                ) : (
                  <Text style={[styles.saveText, { color: theme.accentText }]}>
                    Save & Sync
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  titleWrap: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 14, fontWeight: "700" },
  meta: { fontSize: 11, fontWeight: "500", marginTop: 1 },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  editText: { fontSize: 11, fontWeight: "600" },
  body: { fontSize: 13, lineHeight: 19 },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
    justifyContent: "center",
    padding: 18,
  },
  modalCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitle: { fontSize: 17, fontWeight: "700" },
  input: {
    minHeight: 150,
    maxHeight: 240,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  counterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  counterText: { fontSize: 12, fontWeight: "600" },
  syncHint: { fontSize: 11 },
  errorText: { fontSize: 12, fontWeight: "500" },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 4 },
  actionBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "transparent",
  },
  cancelText: { fontSize: 14, fontWeight: "600" },
  saveText: { fontSize: 14, fontWeight: "700" },
});
