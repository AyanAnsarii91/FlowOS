import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Calendar, ChevronDown, X } from "lucide-react-native";
import * as Haptics from "expo-haptics";

import { useAppTheme } from "../../store/useThemeStore";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 100 }, (_, i) => String(CURRENT_YEAR - i));

const pad2 = (n) => String(n).padStart(2, "0");

const parseDob = (dob) => {
  const match = String(dob || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { year: "", month: "", day: "" };
  return { year: match[1], month: match[2], day: match[3] };
};

const getDaysInMonth = (year, month) => {
  const y = Number(year) || 2000;
  const m = Number(month) || 1;
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: count }, (_, i) => pad2(i + 1));
};

export default function DobDropdownPicker({ value, onChange }) {
  const { theme } = useAppTheme();
  const parsed = useMemo(() => parseDob(value), [value]);
  const [activeField, setActiveField] = useState(null); // "day" | "month" | "year" | null

  const days = useMemo(
    () => getDaysInMonth(parsed.year, parsed.month),
    [parsed.year, parsed.month]
  );

  const emit = (nextYear, nextMonth, nextDay) => {
    const y = nextYear || String(CURRENT_YEAR - 20);
    const m = nextMonth || "01";
    const d = nextDay || "01";
    onChange(`${y}-${m}-${d}`);
  };

  const options =
    activeField === "day"
      ? days.map((d) => ({ value: d, label: d }))
      : activeField === "month"
        ? MONTHS.map((label, i) => ({ value: pad2(i + 1), label }))
        : YEARS.map((y) => ({ value: y, label: y }));

  const handleSelect = (val) => {
    Haptics.selectionAsync();
    if (activeField === "day") emit(parsed.year, parsed.month, val);
    if (activeField === "month") emit(parsed.year, val, parsed.day);
    if (activeField === "year") emit(val, parsed.month, parsed.day);
    setActiveField(null);
  };

  const monthLabel = parsed.month ? MONTHS[Number(parsed.month) - 1] : "Month";

  return (
    <>
      <View style={styles.row}>
        {[
          { key: "day", label: parsed.day || "Day" },
          { key: "month", label: monthLabel },
          { key: "year", label: parsed.year || "Year" },
        ].map((item) => (
          <Pressable
            key={item.key}
            onPress={() => { Haptics.selectionAsync(); setActiveField(item.key); }}
            style={[
              styles.dropdown,
              { backgroundColor: theme.surfaceSoft, borderColor: theme.border },
            ]}
          >
            <Text
              style={[
                styles.dropdownText,
                { color: parsed[item.key] ? theme.text : theme.textMuted },
              ]}
            >
              {item.label}
            </Text>
            <ChevronDown size={14} color={theme.textMuted} />
          </Pressable>
        ))}
      </View>

      <Modal
        visible={Boolean(activeField)}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveField(null)}
      >
        <View style={styles.backdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.bg, borderColor: theme.borderStrong },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Calendar size={16} color={theme.accent} />
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Select {activeField ? activeField.toUpperCase() : ""}
                </Text>
              </View>
              <Pressable onPress={() => setActiveField(null)}>
                <X size={20} color={theme.textMuted} />
              </Pressable>
            </View>

            <FlatList
              data={options}
              keyExtractor={(item) => item.value}
              style={styles.list}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => {
                const selected = parsed[activeField] === item.value;
                return (
                  <Pressable
                    onPress={() => handleSelect(item.value)}
                    style={[
                      styles.optionRow,
                      selected && { backgroundColor: theme.accentSoft },
                    ]}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        { color: selected ? theme.accent : theme.text },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  dropdown: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  dropdownText: { fontSize: 13, fontWeight: "600" },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    maxHeight: "62%",
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  modalTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  modalTitle: { fontSize: 15, fontWeight: "700" },
  list: { flexGrow: 0 },
  optionRow: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10 },
  optionText: { fontSize: 15, fontWeight: "600", textAlign: "center" },
});
