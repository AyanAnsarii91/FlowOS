import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import {
  BatteryCharging,
  Bell,
  Bluetooth,
  Calendar,
  Camera,
  ChevronRight,
  Mic,
  Phone,
  ShieldCheck,
  Smartphone,
  Volume2,
} from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";
import { useSessionStore } from "../../store/useSessionStore";
import { isEnabled as isAccessibilityEnabled, openAccessibilitySettings } from "../../services/native/system/accessibility/accessibilityService";
import {
  isIgnoringBatteryOptimizations,
  requestIgnoreBatteryOptimizations,
} from "../../services/native/system/device/systemService";
import { canDrawOverlays, openOverlaySettings } from "../../services/native/ui/skydiveExtrasService";
import { getUpcomingEvents } from "../../services/native/system/personal/calendarService";
import { getActiveInputSource } from "../../services/audio/audioService";
import { checkPermissionStatus, openPermissionScreen } from "../../services/native/system/accessibility/intentBridgeService";
import { openAutoStartSettings } from "../../services/native/system/device/deviceControlService";

const openAppSettingsSafe = () => {
  try { Linking.openSettings().catch(() => {}); } catch { /* safe ignore */ }
};

/**
 * Compact live Permissions Checklist + Mic/Hardware Diagnostics card for ControlScreen.
 */
export default function CapabilitiesChecklistCard({ accessEnabled }) {
  const { theme } = useAppTheme();
  const isActive = useSessionStore((s) => s.isActive);
  const mediaDucking = useSessionStore((s) => s.mediaDucking);
  const toggleMediaDucking = useSessionStore((s) => s.toggleMediaDucking);
  const sensorsEnabled = useSessionStore((s) => s.sensorsEnabled !== false);

  const [batteryOk, setBatteryOk] = useState(false);
  const [overlayOk, setOverlayOk] = useState(false);
  const [calendarOk, setCalendarOk] = useState(false);
  const [notifListenerOk, setNotifListenerOk] = useState(false);
  const [usageOk, setUsageOk] = useState(false);
  const [allFilesOk, setAllFilesOk] = useState(false);
  const [exactAlarmOk, setExactAlarmOk] = useState(false);
  const [btConnected, setBtConnected] = useState(false);

  useEffect(() => {
    isIgnoringBatteryOptimizations().then((r) => setBatteryOk(Boolean(r?.ignoring))).catch(() => {});
    canDrawOverlays().then((r) => setOverlayOk(Boolean(r?.granted ?? r))).catch(() => {});
    getUpcomingEvents(1).then((r) => setCalendarOk(Boolean(r?.ok))).catch(() => {});
    checkPermissionStatus("NOTIFICATION_LISTENER").then((r) => setNotifListenerOk(Boolean(r?.granted))).catch(() => {});
    checkPermissionStatus("USAGE_STATS").then((r) => setUsageOk(Boolean(r?.granted))).catch(() => {});
    checkPermissionStatus("ALL_FILES").then((r) => setAllFilesOk(Boolean(r?.granted))).catch(() => {});
    checkPermissionStatus("EXACT_ALARM").then((r) => setExactAlarmOk(Boolean(r?.granted))).catch(() => {});
    const st = useSessionStore.getState();
    setBtConnected(getActiveInputSource() === "bluetooth" || st.audioInputSource === "buds");
  }, [accessEnabled]);

  const items = [
    { key: "access", label: "Accessibility Service", ok: accessEnabled, icon: ShieldCheck, onPress: () => openAccessibilitySettings() },
    { key: "shot", label: "Screenshot Capability", ok: accessEnabled, icon: Camera, onPress: () => openAccessibilitySettings() },
    { key: "battery", label: "Battery Exemption", ok: batteryOk, icon: BatteryCharging, onPress: () => requestIgnoreBatteryOptimizations() },
    { key: "autostart", label: "Auto-Start (ColorOS/OEM)", ok: batteryOk, icon: Smartphone, onPress: () => openAutoStartSettings() },
    { key: "notif_listener", label: "Notification Reader", ok: notifListenerOk, icon: Bell, onPress: () => openPermissionScreen("NOTIFICATION_LISTENER") },
    { key: "overlay", label: "Display Over Other Apps", ok: overlayOk, icon: Bell, onPress: () => openOverlaySettings?.() || openPermissionScreen("OVERLAY") },
    { key: "usage", label: "Usage Access", ok: usageOk, icon: Smartphone, onPress: () => openPermissionScreen("USAGE_STATS") },
    { key: "files", label: "All Files Access", ok: allFilesOk, icon: ShieldCheck, onPress: () => openPermissionScreen("ALL_FILES") },
    { key: "alarm", label: "Exact Alarms", ok: exactAlarmOk, icon: Bell, onPress: () => openPermissionScreen("EXACT_ALARM") },
    { key: "calendar", label: "Calendar Permission", ok: calendarOk, icon: Calendar, onPress: openAppSettingsSafe },
  ];

  const toggleSensors = () => {
    Haptics.selectionAsync();
    useSessionStore.setState({ sensorsEnabled: !sensorsEnabled });
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>PERMISSIONS & CAPABILITIES</Text>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {items.map((item, idx) => {
          const Icon = item.icon;
          return (
            <View key={item.key}>
              {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
              <Pressable
                onPress={() => { Haptics.selectionAsync(); try { item.onPress?.(); } catch { /* safe */ } }}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.72 }]}
              >
                <View style={styles.rowLeft}>
                  <Icon size={17} color={item.ok ? theme.success : theme.warning} />
                  <Text style={[styles.rowTitle, { color: theme.text }]}>{item.label}</Text>
                </View>
                <View style={styles.rowRight}>
                  <Text style={[styles.pill, { color: item.ok ? theme.success : theme.warning }]}>
                    ● {item.ok ? "Ready" : "Tap"}
                  </Text>
                  {!item.ok ? <ChevronRight size={14} color={theme.textMuted} /> : null}
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>

      <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>HARDWARE & MIC DIAGNOSTICS</Text>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            {btConnected ? <Bluetooth size={17} color={theme.accent} /> : <Mic size={17} color={theme.textSecondary} />}
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              {btConnected ? "Bluetooth SCO Mic" : "Phone Built-in Mic"}
            </Text>
          </View>
          <Text style={[styles.pill, { color: isActive ? theme.success : theme.textMuted }]}>
            ● {isActive ? "WS Live" : "Standby"}
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: theme.border }]} />
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Volume2 size={17} color={theme.accent} />
            <Text style={[styles.rowTitle, { color: theme.text }]}>Auto-Duck Music</Text>
          </View>
          <Switch value={mediaDucking} onValueChange={() => { Haptics.selectionAsync(); toggleMediaDucking(); }} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#ffffff" />
        </View>
        <View style={[styles.divider, { backgroundColor: theme.border }]} />
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Smartphone size={17} color={theme.accent} />
            <Text style={[styles.rowTitle, { color: theme.text }]}>Face-Down Mute / Shake</Text>
          </View>
          <Switch value={sensorsEnabled} onValueChange={toggleSensors} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#ffffff" />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%" },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.5, marginTop: 18, marginBottom: 8, marginLeft: 4 },
  card: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 11, gap: 10 },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  pill: { fontSize: 12, fontWeight: "700" },
  divider: { height: 1, width: "100%" },
});
