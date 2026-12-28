import { useCallback, useEffect, useState } from "react";
import { PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, CheckCircle2, PhoneCall, PhoneIncoming, PhoneOutgoing, Plus, ShieldCheck, Trash2, X, XCircle } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useSessionStore } from "../../../store/useSessionStore";
import { useResponsive } from "../../../utils/responsive";
import { DEFAULT_CALLING_PREFS } from "../../../services/calling/callAgentStateMachine";
import { getCallPermissionsStatus, isCallAgentNativeAvailable } from "../../../services/calling/callAgentNative";
import { clearCallHistory, loadCallHistory } from "../../../services/calling/callHistoryStore";

const INBOUND_MODES = [
  { key: "ask_first", label: "Ask Me First" },
  { key: "auto_when_busy", label: "Auto When Busy" },
  { key: "outbound_only", label: "Outbound Only" },
];
const COUNTDOWNS = [
  { val: 0, label: "Manual" },
  { val: 8, label: "8s" },
  { val: 12, label: "12s" },
];
const TONES = [
  { key: "warm", label: "Warm & Polite" },
  { key: "professional", label: "Professional" },
  { key: "casual", label: "Casual" },
];
const LANGS = [
  { key: "hinglish", label: "Hinglish" },
  { key: "en", label: "English" },
  { key: "auto", label: "Auto" },
];
const MAX_DURATIONS = [
  { val: 60, label: "1m" },
  { val: 120, label: "2m" },
  { val: 180, label: "3m" },
];

export default function CallingAgentSettingsScreen({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();
  const rawPrefs = useSessionStore((s) => s.callingPrefs);
  const setCallingPrefs = useSessionStore((s) => s.setCallingPrefs);
  const prefs = { ...DEFAULT_CALLING_PREFS, ...(rawPrefs || {}) };

  const [perms, setPerms] = useState({ callPhone: false, answerCalls: false, phoneState: false, contacts: false });
  const [nativeReady, setNativeReady] = useState(isCallAgentNativeAvailable());
  const [vipInput, setVipInput] = useState("");
  const [logs, setLogs] = useState([]);

  const refreshAll = useCallback(() => {
    setNativeReady(isCallAgentNativeAvailable());
    getCallPermissionsStatus().then(setPerms).catch(() => {});
    loadCallHistory().then(setLogs).catch(() => {});
  }, []);

  useEffect(() => { refreshAll(); }, [refreshAll]);

  const updatePref = (patch) => { Haptics.selectionAsync(); setCallingPrefs(patch); };

  const requestCallPerms = async () => {
    if (Platform.OS !== "android") return;
    Haptics.selectionAsync();
    const list = [
      PermissionsAndroid.PERMISSIONS.CALL_PHONE,
      PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
      PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
      ...(Platform.Version >= 26 ? [PermissionsAndroid.PERMISSIONS.ANSWER_PHONE_CALLS] : []),
    ].filter(Boolean);
    try { await PermissionsAndroid.requestMultiple(list); } catch { /* ignore */ }
    refreshAll();
  };

  const addVip = () => {
    const clean = vipInput.trim();
    if (!clean) return;
    const cur = Array.isArray(prefs.vipAlwaysAsk) ? prefs.vipAlwaysAsk : [];
    if (!cur.some((v) => v.toLowerCase() === clean.toLowerCase())) {
      updatePref({ vipAlwaysAsk: [...cur, clean] });
    }
    setVipInput("");
  };

  const removeVip = (name) => {
    const cur = Array.isArray(prefs.vipAlwaysAsk) ? prefs.vipAlwaysAsk : [];
    updatePref({ vipAlwaysAsk: cur.filter((v) => v !== name) });
  };

  const handleClearLogs = async () => {
    Haptics.selectionAsync();
    await clearCallHistory();
    setLogs([]);
  };

  const permRows = [
    { key: "callPhone", label: "Phone (Dial calls)", ok: Boolean(perms.callPhone) },
    { key: "answerCalls", label: "Answer Calls", ok: Boolean(perms.answerCalls) },
    { key: "contacts", label: "Contacts lookup", ok: Boolean(perms.contacts) },
    { key: "phoneState", label: "Call State listener", ok: Boolean(perms.phoneState) },
  ];
  const allGranted = permRows.every((p) => p.ok);

  const renderChipRow = (items, selected, onSelect) => (
    <View style={styles.chipRow}>
      {items.map((item) => {
        const val = item.key ?? item.val;
        const active = selected === val;
        return (
          <Pressable
            key={String(val)}
            onPress={() => onSelect(val)}
            style={[styles.chip, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
          >
            <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView
        contentContainerStyle={[
          styles.inner,
          { paddingTop: Math.max(insets.top, 28) + 14, paddingBottom: Math.max(insets.bottom, 12) + 96, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable onPress={onBack} style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <View style={styles.flexOne}>
            <Text style={[styles.title, { color: theme.text }]}>AI Calling Agent</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>Smart call attendance, natural intro & summaries</Text>
          </View>
        </View>

        <View style={[styles.card, styles.toggleRow, { backgroundColor: theme.surface, borderColor: prefs.enabled ? theme.accent : theme.border }]}>
          <View style={styles.rowLeft}>
            <View style={[styles.iconBadge, { backgroundColor: theme.accentSoft }]}><PhoneCall size={18} color={theme.accent} /></View>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Enable AI Calling Agent</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>{prefs.enabled ? "Ready to assist incoming & outbound calls" : "Paused — you handle all calls directly"}</Text>
            </View>
          </View>
          <Switch value={Boolean(prefs.enabled)} onValueChange={(v) => updatePref({ enabled: v })} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>PERMISSIONS READINESS</Text>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 }]}>
          {!nativeReady ? (
            <Text style={[styles.rowSub, { color: theme.warning }]}>Calling module activates automatically after installing the updated app build.</Text>
          ) : null}
          {permRows.map((p) => (
            <View key={p.key} style={styles.permRow}>
              <View style={styles.rowLeft}>
                {p.ok ? <CheckCircle2 size={16} color="#10b981" /> : <XCircle size={16} color={theme.textMuted} />}
                <Text style={[styles.permLabel, { color: theme.text }]}>{p.label}</Text>
              </View>
              <Text style={[styles.permState, { color: p.ok ? "#10b981" : theme.textMuted }]}>{p.ok ? "Ready" : "Needed"}</Text>
            </View>
          ))}
          {!allGranted ? (
            <Pressable onPress={requestCallPerms} style={[styles.primaryBtn, { backgroundColor: theme.accent }]}>
              <ShieldCheck size={16} color={theme.accentText} />
              <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>Grant Permissions</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>INCOMING CALL BEHAVIOR</Text>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 12 }]}>
          {renderChipRow(INBOUND_MODES, prefs.inboundMode, (val) => updatePref({ inboundMode: val }))}
          <Text style={[styles.miniLabel, { color: theme.textMuted }]}>Auto-attend countdown</Text>
          {renderChipRow(COUNTDOWNS, Number(prefs.autoAttendAfterSec) || 0, (val) => updatePref({ autoAttendAfterSec: val }))}
          <View style={styles.toggleRow}>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Confirm before dialing</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>Double-check before placing outbound calls</Text>
            </View>
            <Switch value={prefs.confirmBeforeDial !== false} onValueChange={(v) => updatePref({ confirmBeforeDial: v })} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
          </View>
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>VOICE & CONVERSATION</Text>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 12 }]}>
          <Text style={[styles.miniLabel, { color: theme.textMuted }]}>Opening intro message</Text>
          <TextInput
            value={prefs.introTemplate}
            onChangeText={(t) => setCallingPrefs({ introTemplate: t })}
            placeholder="Hello, namaste! Main Ayan ka assistant bol raha hoon."
            placeholderTextColor={theme.textMuted}
            multiline
            style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
          />
          <Text style={[styles.miniLabel, { color: theme.textMuted }]}>Tone</Text>
          {renderChipRow(TONES, prefs.tone, (val) => updatePref({ tone: val }))}
          <Text style={[styles.miniLabel, { color: theme.textMuted }]}>Language</Text>
          {renderChipRow(LANGS, prefs.language, (val) => updatePref({ language: val }))}
          <View style={styles.toggleRow}>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Speakerphone Voice Bridge</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>Android blocks direct in-call audio injection, so replies bridge via speakerphone automatically.</Text>
            </View>
            <Switch value={prefs.speakerphoneBridge !== false} onValueChange={(v) => updatePref({ speakerphoneBridge: v })} trackColor={{ false: theme.surfaceSoft, true: theme.accent }} thumbColor="#fff" />
          </View>
          <Text style={[styles.miniLabel, { color: theme.textMuted }]}>Max call length</Text>
          {renderChipRow(MAX_DURATIONS, Number(prefs.maxCallDurationSec) || 120, (val) => updatePref({ maxCallDurationSec: val }))}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>VIP / ALWAYS ASK FIRST</Text>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 }]}>
          <View style={styles.vipInputRow}>
            <TextInput
              value={vipInput}
              onChangeText={setVipInput}
              placeholder="Name or number (e.g. Papa)"
              placeholderTextColor={theme.textMuted}
              onSubmitEditing={addVip}
              style={[styles.vipInput, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
            />
            <Pressable onPress={addVip} style={[styles.addBtn, { backgroundColor: theme.accent }]}>
              <Plus size={18} color={theme.accentText} />
            </Pressable>
          </View>
          {(prefs.vipAlwaysAsk || []).length === 0 ? (
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>Contacts added here always ask you first, even when Auto When Busy is on.</Text>
          ) : (
            <View style={styles.vipList}>
              {(prefs.vipAlwaysAsk || []).map((name) => (
                <Pressable key={name} onPress={() => removeVip(name)} style={[styles.vipPill, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
                  <Text style={[styles.vipPillText, { color: theme.text }]}>{name}</Text>
                  <X size={13} color={theme.textMuted} />
                </Pressable>
              ))}
            </View>
          )}
        </View>

        <View style={styles.logHeaderRow}>
          <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 22, marginBottom: 0 }]}>RECENT CALL SUMMARIES</Text>
          {logs.length > 0 ? (
            <Pressable onPress={handleClearLogs} style={styles.clearBtn}>
              <Trash2 size={14} color={theme.textMuted} />
              <Text style={[styles.clearText, { color: theme.textMuted }]}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginTop: 10, gap: 10 }]}>
          {logs.length === 0 ? (
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>No AI-handled calls yet. Summaries appear here after each call.</Text>
          ) : (
            logs.slice(0, 10).map((item, idx) => (
              <View key={item.id || idx}>
                {idx > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
                <View style={styles.logItem}>
                  <View style={[styles.iconBadge, { backgroundColor: theme.surfaceSoft }]}>
                    {item.direction === "outbound" ? <PhoneOutgoing size={16} color="#38bdf8" /> : <PhoneIncoming size={16} color="#10b981" />}
                  </View>
                  <View style={styles.flexOne}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{item.callerName}</Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={2}>{item.summary}</Text>
                    <Text style={[styles.logMeta, { color: theme.textMuted }]}>{item.durationSec}s · {item.direction === "outbound" ? "Outbound" : "Inbound"} · {item.outcome}</Text>
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
  subtitle: { fontSize: 12, fontWeight: "500", marginTop: 2 },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.4, marginTop: 20, marginBottom: 8, marginLeft: 4 },
  miniLabel: { fontSize: 12, fontWeight: "600" },
  card: { borderRadius: 18, borderWidth: 1, padding: 14 },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  iconBadge: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowSub: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  permRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  permLabel: { fontSize: 13, fontWeight: "600" },
  permState: { fontSize: 12, fontWeight: "700" },
  primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 11, borderRadius: 12, marginTop: 4 },
  primaryBtnText: { fontSize: 13, fontWeight: "700" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingVertical: 9, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "700" },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, minHeight: 54, textAlignVertical: "top" },
  vipInputRow: { flexDirection: "row", gap: 8 },
  vipInput: { flex: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
  addBtn: { width: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  vipList: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  vipPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  vipPillText: { fontSize: 12, fontWeight: "600" },
  logHeaderRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  clearBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingBottom: 2 },
  clearText: { fontSize: 12, fontWeight: "600" },
  logItem: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 4 },
  logMeta: { fontSize: 11, marginTop: 3 },
  divider: { height: 1, width: "100%", marginVertical: 6 },
});