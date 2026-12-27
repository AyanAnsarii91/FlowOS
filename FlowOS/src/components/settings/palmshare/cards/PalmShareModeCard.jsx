import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import { HelpCircle, Radio, Radar, Square, WifiOff } from "lucide-react-native";

export default function PalmShareModeCard({
  theme,
  settings,
  mode,
  busy,
  onUpdateSettings,
  onStartReceiving,
  onStartScanning,
  onStopSession,
  onOpenGuide,
}) {
  const isAdvertising = mode === "advertising";
  const isDiscovering = mode === "discovering";
  const isRunning = isAdvertising || isDiscovering || mode === "connected";

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.rowBetween}>
        <View style={styles.titleWrap}>
          <View style={[styles.badge, { backgroundColor: "rgba(56,189,248,0.16)" }]}>
            <WifiOff size={17} color="#38bdf8" />
          </View>
          <View style={styles.flexOne}>
            <View style={styles.titleLine}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>PalmShare P2P</Text>
              {onOpenGuide ? (
                <Pressable onPress={onOpenGuide} hitSlop={8}>
                  <HelpCircle size={15} color={theme.textMuted} />
                </Pressable>
              ) : null}
            </View>
            <Text style={[styles.cardSub, { color: theme.textMuted }]}>
              Offline Bluetooth + Wi-Fi Direct · Zero internet
            </Text>
          </View>
        </View>
        <Switch
          value={Boolean(settings.enabled)}
          onValueChange={(enabled) => {
            Haptics.selectionAsync();
            onUpdateSettings({ enabled });
            if (!enabled && isRunning) onStopSession();
          }}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#ffffff"
        />
      </View>

      <Text style={[styles.label, { color: theme.textMuted }]}>DEVICE NAME</Text>
      <TextInput
        value={settings.deviceName}
        onChangeText={(deviceName) => onUpdateSettings({ deviceName })}
        placeholder="FlowOS Device"
        placeholderTextColor={theme.textMuted}
        maxLength={32}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border },
        ]}
      />

      <View style={styles.btnRow}>
        <Pressable
          disabled={!settings.enabled || busy}
          onPress={() => {
            Haptics.selectionAsync();
            if (isAdvertising) onStopSession();
            else onStartReceiving();
          }}
          style={[
            styles.actionBtn,
            {
              backgroundColor: isAdvertising ? "#10b981" : theme.surfaceSoft,
              borderColor: isAdvertising ? "#10b981" : theme.border,
              opacity: settings.enabled && !busy ? 1 : 0.5,
            },
          ]}
        >
          <Radio size={15} color={isAdvertising ? "#041018" : theme.text} />
          <Text style={[styles.btnText, { color: isAdvertising ? "#041018" : theme.text }]}>
            {isAdvertising ? "Visible" : "Receive"}
          </Text>
        </Pressable>

        <Pressable
          disabled={!settings.enabled || busy}
          onPress={() => {
            Haptics.selectionAsync();
            if (isDiscovering) onStopSession();
            else onStartScanning();
          }}
          style={[
            styles.actionBtn,
            {
              backgroundColor: isDiscovering ? theme.accent : theme.surfaceSoft,
              borderColor: isDiscovering ? theme.accent : theme.border,
              opacity: settings.enabled && !busy ? 1 : 0.5,
            },
          ]}
        >
          <Radar size={15} color={isDiscovering ? theme.accentText : theme.text} />
          <Text style={[styles.btnText, { color: isDiscovering ? theme.accentText : theme.text }]}>
            {isDiscovering ? "Scanning" : "Scan Nearby"}
          </Text>
        </Pressable>

        {isRunning ? (
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onStopSession();
            }}
            style={[styles.stopBtn, { backgroundColor: "rgba(239,68,68,0.18)", borderColor: "#ef4444" }]}
          >
            <Square size={14} color="#ef4444" fill="#ef4444" />
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <View style={styles.rowBetween}>
        <View style={styles.flexOne}>
          <Text style={[styles.settingTitle, { color: theme.text }]}>Keep Screen Awake</Text>
          <Text style={[styles.cardSub, { color: theme.textMuted }]}>
            Prevents sleep drops during 4–5 GB transfers
          </Text>
        </View>
        <Switch
          value={Boolean(settings.keepScreenAwake)}
          onValueChange={(keepScreenAwake) => {
            Haptics.selectionAsync();
            onUpdateSettings({ keepScreenAwake });
          }}
          trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
          thumbColor="#ffffff"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  titleWrap: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  badge: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  settingTitle: { fontSize: 13.5, fontWeight: "600" },
  cardSub: { fontSize: 11.5, marginTop: 1, lineHeight: 15 },
  label: { fontSize: 10.5, fontWeight: "700", letterSpacing: 1.2, marginTop: 2 },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13.5 },
  btnRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
  },
  btnText: { fontSize: 13, fontWeight: "700" },
  stopBtn: { width: 42, height: 40, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  divider: { height: 1, width: "100%" },
});
