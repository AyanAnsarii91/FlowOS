import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { FolderOpen, Settings, ShieldCheck } from "lucide-react-native";

const STATUS_STYLE = {
  granted: { bg: "rgba(16,185,129,0.16)", fg: "#10b981", label: "Allowed" },
  denied: { bg: "rgba(245,158,11,0.16)", fg: "#f59e0b", label: "Allow" },
  blocked: { bg: "rgba(239,68,68,0.16)", fg: "#ef4444", label: "Settings" },
  unavailable: { bg: "rgba(148,163,184,0.16)", fg: "#94a3b8", label: "N/A" },
  unknown: { bg: "rgba(148,163,184,0.16)", fg: "#94a3b8", label: "Check" },
};

export default function PalmSharePermissionsCard({
  theme,
  permissions,
  saveSubfolder,
  onRequestGroup,
  onOpenSettings,
}) {
  const rows = [
    { key: "nearbyBt", title: "Nearby / Bluetooth", sub: "Scan & connect peer devices", group: "nearby" },
    { key: "wifiLoc", title: "Wi-Fi / Location", sub: "Direct P2P transport link", group: "wifi" },
    { key: "notifications", title: "Notifications", sub: "Transfer status alerts (Android 13+)", group: "notifications" },
    { key: "biometric", title: "Biometric Gate", sub: "Device fingerprint / face unlock", group: null },
  ];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <ShieldCheck size={16} color={theme.accent} />
        <Text style={[styles.cardTitle, { color: theme.text }]}>Permissions & Storage</Text>
      </View>

      {rows.map((row, idx) => {
        const status = permissions?.[row.key] || "unknown";
        const chip = STATUS_STYLE[status] || STATUS_STYLE.unknown;
        const canTap = Boolean(row.group) && status !== "granted";
        return (
          <View key={row.key}>
            {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
            <View style={styles.permRow}>
              <View style={styles.flexOne}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{row.title}</Text>
                <Text style={[styles.rowSub, { color: theme.textMuted }]}>{row.sub}</Text>
              </View>
              <Pressable
                disabled={!canTap}
                onPress={() => {
                  Haptics.selectionAsync();
                  if (status === "blocked") onOpenSettings();
                  else onRequestGroup(row.group);
                }}
                style={[styles.chip, { backgroundColor: chip.bg }]}
              >
                <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
              </Pressable>
            </View>
          </View>
        );
      })}

      <View style={[styles.folderBox, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
        <FolderOpen size={15} color="#38bdf8" />
        <Text style={[styles.folderText, { color: theme.textMuted }]}>
          Save folder: <Text style={{ color: theme.text, fontWeight: "700" }}>Download/{saveSubfolder || "PalmShare"}/</Text>
        </Text>
      </View>

      <Pressable onPress={onOpenSettings} style={styles.settingsLink}>
        <Settings size={13} color={theme.textMuted} />
        <Text style={[styles.settingsLinkText, { color: theme.textMuted }]}>Open Android App Settings</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 8 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 2 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  permRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6, gap: 10 },
  flexOne: { flex: 1 },
  rowTitle: { fontSize: 13, fontWeight: "600" },
  rowSub: { fontSize: 11, marginTop: 1 },
  divider: { height: 1, width: "100%" },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontSize: 11, fontWeight: "700" },
  folderBox: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 11, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4 },
  folderText: { fontSize: 12 },
  settingsLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingTop: 4 },
  settingsLinkText: { fontSize: 11.5, fontWeight: "600" },
});
