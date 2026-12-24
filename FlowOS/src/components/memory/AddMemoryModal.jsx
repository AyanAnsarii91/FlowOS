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
import { X } from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";

const MEMORY_TYPE_OPTIONS = [
  { key: "plan", label: "Plan" },
  { key: "habit", label: "Habit" },
  { key: "note", label: "Note" },
];

export default function AddMemoryModal({ visible, onClose, onSave }) {
  const { theme } = useAppTheme();
  const [text, setText] = useState("");
  const [type, setType] = useState("note");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleClose = () => {
    setError(null);
    setText("");
    setType("note");
    onClose();
  };

  const handleSave = async () => {
    const cleaned = text.trim();
    if (!cleaned) {
      setError("Please enter a memory before saving.");
      return;
    }

    setSaving(true);
    setError(null);
    const result = await onSave({ text: cleaned, type, speaker: "owner" });
    setSaving(false);

    if (result?.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      handleClose();
    } else {
      setError(result?.error || "Failed to save memory.");
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.backdrop}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: theme.bg, borderColor: theme.borderStrong },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.text }]}>Add Memory</Text>
            <Pressable onPress={handleClose} accessibilityLabel="Close modal">
              <X size={20} color={theme.textMuted} />
            </Pressable>
          </View>

          <Text style={[styles.label, { color: theme.textMuted }]}>TYPE</Text>
          <View style={styles.typeRow}>
            {MEMORY_TYPE_OPTIONS.map((opt) => {
              const active = type === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setType(opt.key);
                  }}
                  style={[
                    styles.typePill,
                    {
                      backgroundColor: active ? theme.accentSoft : theme.surface,
                      borderColor: active ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.typeText,
                      { color: active ? theme.accent : theme.textSecondary },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            textAlignVertical="top"
            placeholder="e.g. Cricket practice every Sunday at 4 PM..."
            placeholderTextColor={theme.textMuted}
            style={[
              styles.input,
              {
                color: theme.text,
                backgroundColor: theme.surface,
                borderColor: theme.border,
              },
            ]}
          />

          {error ? (
            <Text style={[styles.errorText, { color: theme.danger }]}>
              {error}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              onPress={handleClose}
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
                  Save Memory
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
    justifyContent: "center",
    padding: 18,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { fontSize: 17, fontWeight: "700" },
  label: { fontSize: 10, fontWeight: "700", letterSpacing: 1.4, marginTop: 2 },
  typeRow: { flexDirection: "row", gap: 8 },
  typePill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  typeText: { fontSize: 13, fontWeight: "600" },
  input: {
    minHeight: 110,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  errorText: { fontSize: 12, fontWeight: "500" },
  actions: { flexDirection: "row", gap: 10, marginTop: 4 },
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
