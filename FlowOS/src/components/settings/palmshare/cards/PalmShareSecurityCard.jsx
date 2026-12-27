import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Camera, Fingerprint, Hand, Info } from "lucide-react-native";

const BIO_MODES = [
  { key: "sensitive_only", label: "Sensitive" },
  { key: "always", label: "Always" },
  { key: "off", label: "Off" },
];

const GRAB_MODES = [
  { key: "smart", label: "Smart" },
  { key: "screenshot_only", label: "Screenshot" },
  { key: "ask", label: "Ask" },
];

export default function PalmShareSecurityCard({
  theme,
  settings,
  gestureState,
  onUpdateSettings,
  onToggleGestureMode,
  onRequestCameraPerm,
  onOpenSettings,
  onToggleGestureTest,
}) {
  const renderPills = (options, activeKey, onSelect) => (
    <View style={styles.pillRow}>
      {options.map((opt) => {
        const active = activeKey === opt.key;
        return (
          <Pressable
            key={opt.key}
            onPress={() => {
              Haptics.selectionAsync();
              onSelect(opt.key);
            }}
            style={[
              styles.pill,
              {
                backgroundColor: active ? theme.accent : theme.surfaceSoft,
                borderColor: active ? theme.accent : theme.border,
              },
            ]}
          >
            <Text style={[styles.pillText, { color: active ? theme.accentText : theme.text }]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <Fingerprint size={16} color="#a78bfa" />
        <Text style={[styles.cardTitle, { color: theme.text }]}>Security & Grab Rules</Text>
      </View>

      <Text style={[styles.label, { color: theme.textMuted }]}>BIOMETRIC GATE BEFORE SEND</Text>
      {renderPills(BIO_MODES, settings.biometricMode, (biometricMode) => onUpdateSettings({ biometricMode }))}

      <Text style={[styles.label, { color: theme.textMuted }]}>AUTO-GRAB RULE</Text>
      {renderPills(GRAB_MODES, settings.autoGrabMode, (autoGrabMode) => onUpdateSettings({ autoGrabMode }))}

      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <View style={styles.rowBetween}>
        <View style={styles.flexOne}>
          <Text style={[styles.rowTitle, { color: theme.text }]}>Auto-Accept Known Peers</Text>
          <Text style={[styles.rowSub, { color: theme.textMuted }]}>
            Skip confirmation prompt for previously paired names (off by default)
          </Text>
        </View>
        <Switch
          value={Boolean(settings.autoAcceptKnownPeers)}
          onValueChange={(autoAcceptKnownPeers) => {
            Haptics.selectionAsync();
            onUpdateSettings({ autoAcceptKnownPeers });
          }}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#ffffff"
        />
      </View>

      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <View style={styles.rowBetween}>
        <View style={styles.rowLeft}>
          <Hand size={15} color="#38bdf8" />
          <View style={styles.flexOne}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>Gesture Mode (Beta)</Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Front camera Open Palm / Fist shortcuts
            </Text>
          </View>
        </View>
        <Switch
          value={Boolean(settings.gestureMode)}
          onValueChange={(next) => {
            Haptics.selectionAsync();
            onToggleGestureMode?.(next);
          }}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#ffffff"
        />
      </View>

      <View style={styles.rowBetween}>
        <View style={styles.rowLeft}>
          <Camera size={14} color={theme.textMuted} />
          <Text style={[styles.rowTitle, { color: theme.text }]}>Camera Permission</Text>
        </View>
        <Pressable
          disabled={gestureState?.cameraPermission === "granted"}
          onPress={() => {
            Haptics.selectionAsync();
            if (gestureState?.cameraPermission === "blocked") onOpenSettings?.();
            else onRequestCameraPerm?.();
          }}
          style={[
            styles.permChip,
            {
              backgroundColor:
                gestureState?.cameraPermission === "granted"
                  ? "rgba(16,185,129,0.16)"
                  : gestureState?.cameraPermission === "blocked"
                    ? "rgba(239,68,68,0.16)"
                    : "rgba(245,158,11,0.16)",
            },
          ]}
        >
          <Text
            style={[
              styles.permChipText,
              {
                color:
                  gestureState?.cameraPermission === "granted"
                    ? "#10b981"
                    : gestureState?.cameraPermission === "blocked"
                      ? "#ef4444"
                      : "#f59e0b",
              },
            ]}
          >
            {gestureState?.cameraPermission === "granted"
              ? "Allowed"
              : gestureState?.cameraPermission === "blocked"
                ? "Settings"
                : "Allow"}
          </Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => {
          Haptics.selectionAsync();
          onToggleGestureTest?.();
        }}
        style={[
          styles.testBtn,
          {
            backgroundColor: gestureState?.testOnly ? "rgba(239,68,68,0.16)" : theme.surfaceSoft,
            borderColor: gestureState?.testOnly ? "#ef4444" : theme.border,
          },
        ]}
      >
        <Text style={[styles.pillText, { color: gestureState?.testOnly ? "#ef4444" : theme.accent }]}>
          {gestureState?.testOnly ? "Stop Gesture Test" : "Gesture Test"}
        </Text>
      </Pressable>

      <View style={[styles.noteBox, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
        <Info size={14} color={theme.textMuted} />
        <Text style={[styles.noteText, { color: theme.textMuted }]}>
          4–5 GB+ files use 64-bit streaming save and delete the Nearby temp copy only after verifying size. Transfers do not auto-resume; folders and installed split APKs are not sent directly.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 9 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  label: { fontSize: 10.5, fontWeight: "700", letterSpacing: 1.2, marginTop: 2 },
  pillRow: { flexDirection: "row", gap: 8 },
  pill: { flex: 1, borderRadius: 11, borderWidth: 1, paddingVertical: 8, alignItems: "center" },
  pillText: { fontSize: 12.5, fontWeight: "700" },
  divider: { height: 1, width: "100%", marginVertical: 2 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  flexOne: { flex: 1 },
  rowTitle: { fontSize: 13, fontWeight: "600" },
  rowSub: { fontSize: 11, lineHeight: 15, marginTop: 1 },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  permChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  permChipText: { fontSize: 11, fontWeight: "700" },
  testBtn: { borderRadius: 11, borderWidth: 1, paddingVertical: 9, alignItems: "center" },
  noteBox: { flexDirection: "row", alignItems: "flex-start", gap: 7, borderRadius: 11, borderWidth: 1, padding: 9 },
  noteText: { flex: 1, fontSize: 11, lineHeight: 15 },
});
