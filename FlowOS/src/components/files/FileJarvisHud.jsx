import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { AlertTriangle, ArrowRight, Check, FileEdit, RotateCcw, Settings, Trash2, X } from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";
import { clearFileHud, getFileHudState, subscribeFileHud } from "../../services/actions/files/fileHudBus";
import { openStoragePermissionSettings } from "../../services/native/system/files/filesService";
import { executeDeviceAction } from "../../services/actions/actionExecutor";
import FileResultsDeck from "./FileResultsDeck";

export default function FileJarvisHud() {
  const { theme } = useAppTheme();
  const [hud, setHud] = useState(getFileHudState());

  const spinAnim = useRef(new Animated.Value(0)).current;
  const beamAnim = useRef(new Animated.Value(0)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const undoBarAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => subscribeFileHud((next) => setHud(next)), []);

  useEffect(() => {
    if (!hud.visible) return undefined;
    spinAnim.setValue(0);
    beamAnim.setValue(0);
    shakeAnim.setValue(0);
    pulseAnim.setValue(1);
    undoBarAnim.setValue(1);

    let activeAnim = null;
    if (hud.mode === "scanning" || hud.mode === "reverted") {
      activeAnim = Animated.loop(
        Animated.timing(spinAnim, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true })
      );
      activeAnim.start();
    } else if (hud.mode === "transferring") {
      activeAnim = Animated.loop(
        Animated.timing(beamAnim, { toValue: 1, duration: 950, easing: Easing.inOut(Easing.ease), useNativeDriver: true })
      );
      activeAnim.start();
    } else if (hud.mode === "confirm_required") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      activeAnim = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.03, duration: 550, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 0.99, duration: 550, useNativeDriver: true }),
        ])
      );
      activeAnim.start();
    } else if (hud.mode === "error") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 5, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 0, duration: 55, useNativeDriver: true }),
      ]).start();
    }

    if (hud.canUndo) {
      Animated.timing(undoBarAnim, { toValue: 0, duration: 8000, easing: Easing.linear, useNativeDriver: true }).start();
    }

    return () => { activeAnim?.stop?.(); };
  }, [hud.visible, hud.mode, hud.ts, hud.canUndo, spinAnim, beamAnim, shakeAnim, pulseAnim, undoBarAnim]);

  if (!hud.visible || hud.mode === "idle") return null;

  const spin = spinAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const beamX = beamAnim.interpolate({ inputRange: [0, 1], outputRange: [-46, 46] });
  const borderCol =
    hud.mode === "confirm_required"
      ? "#ef4444"
      : hud.mode === "error"
        ? "#f59e0b"
        : hud.mode === "reverted"
          ? "#10b981"
          : "#38bdf8";

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          transform: [{ translateX: shakeAnim }, { scale: pulseAnim }],
        },
      ]}
      pointerEvents="box-none"
    >
      <View style={[styles.card, { backgroundColor: theme.surfaceStrong || theme.surface, borderColor: borderCol }]}>
        <View style={styles.headerRow}>
          <View style={styles.titleLine}>
            {hud.mode === "scanning" ? (
              <Animated.View style={[styles.radarRing, { transform: [{ rotate: spin }] }]} />
            ) : hud.mode === "reverted" ? (
              <Animated.View style={{ transform: [{ rotate: spin }] }}>
                <RotateCcw size={15} color="#10b981" />
              </Animated.View>
            ) : hud.mode === "confirm_required" ? (
              <Trash2 size={15} color="#ef4444" />
            ) : hud.mode === "error" ? (
              <AlertTriangle size={15} color="#f59e0b" />
            ) : (
              <FileEdit size={15} color="#38bdf8" />
            )}
            <View style={styles.flexOne}>
              <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>{hud.title}</Text>
              {hud.subtitle ? <Text style={[styles.sub, { color: theme.textMuted }]} numberOfLines={1}>{hud.subtitle}</Text> : null}
            </View>
          </View>
          <Pressable onPress={clearFileHud} hitSlop={8} style={styles.closeBtn}>
            <X size={13} color={theme.textMuted} />
          </Pressable>
        </View>

        {hud.mode === "results" ? (
          <FileResultsDeck
            items={hud.items}
            theme={theme}
            onSelectIndex={(idx) => {
              Haptics.selectionAsync();
              executeDeviceAction({ type: "FILE_ACTION", payload: { op: "select_index", targetIndex: idx } });
            }}
          />
        ) : null}

        {hud.mode === "transferring" ? (
          <View style={styles.beamRow}>
            <Text style={[styles.nodePill, { color: theme.text }]} numberOfLines={1}>{hud.source || "Source"}</Text>
            <View style={styles.beamTrack}>
              <Animated.View style={[styles.beamDot, { transform: [{ translateX: beamX }] }]} />
            </View>
            <Text style={[styles.nodePill, { color: "#38bdf8" }]} numberOfLines={1}>{hud.target || "Dest"}</Text>
          </View>
        ) : null}

        {hud.mode === "renamed" && hud.newName ? (
          <View style={styles.renameRow}>
            {hud.oldName ? (
              <>
                <Text style={[styles.oldName, { color: theme.textMuted }]} numberOfLines={1}>{hud.oldName}</Text>
                <ArrowRight size={13} color="#38bdf8" />
              </>
            ) : null}
            <Text style={[styles.newName, { color: "#10b981" }]} numberOfLines={1}>{hud.newName}</Text>
            {hud.extKept ? (
              <View style={styles.extBadge}>
                <Text style={styles.extText}>ext kept</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {hud.mode === "editing" && hud.diffText ? (
          <View style={[styles.diffBox, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
            <Text style={[styles.diffText, { color: "#10b981" }]} numberOfLines={4}>{hud.diffText}</Text>
          </View>
        ) : null}

        {hud.mode === "confirm_required" ? (
          <View style={styles.btnRow}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                executeDeviceAction({ type: "CONFIRM_ACTION", payload: {} });
              }}
              style={[styles.btn, { backgroundColor: "#ef4444" }]}
            >
              <Check size={13} color="#fff" strokeWidth={3} />
              <Text style={styles.whiteBtn}>Confirm</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                executeDeviceAction({ type: "CANCEL_ACTION", payload: {} });
                clearFileHud();
              }}
              style={[styles.btn, { backgroundColor: theme.surfaceSoft, borderWidth: 1, borderColor: theme.border }]}
            >
              <X size={13} color={theme.text} />
              <Text style={[styles.darkText, { color: theme.text }]}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}

        {hud.needsPermission ? (
          <Pressable
            onPress={() => openStoragePermissionSettings()}
            style={[styles.btn, { backgroundColor: "#f59e0b" }]}
          >
            <Settings size={13} color="#041018" />
            <Text style={styles.darkBtn}>Open All Files Access</Text>
          </Pressable>
        ) : null}

        {hud.canUndo ? (
          <View style={styles.undoWrap}>
            <View style={[styles.undoTrack, { backgroundColor: theme.border }]}>
              <Animated.View style={[styles.undoFill, { transform: [{ scaleX: undoBarAnim }] }]} />
            </View>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                executeDeviceAction({ type: "FILE_ACTION", payload: { op: "undo" } });
              }}
              style={styles.undoBtn}
            >
              <RotateCcw size={12} color="#38bdf8" />
              <Text style={styles.undoText}>Undo</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: "absolute", top: 88, left: 16, right: 16, zIndex: 45, alignItems: "center" },
  card: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 12,
    gap: 9,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 8,
  },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 9, flex: 1 },
  flexOne: { flex: 1 },
  title: { fontSize: 13.5, fontWeight: "700" },
  sub: { fontSize: 11, marginTop: 1 },
  closeBtn: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(148,163,184,0.16)" },
  radarRing: { width: 16, height: 16, borderRadius: 8, borderWidth: 2.5, borderColor: "#38bdf8", borderTopColor: "transparent" },
  beamRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  nodePill: { fontSize: 11.5, fontWeight: "700", maxWidth: 96 },
  beamTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "rgba(56,189,248,0.2)", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  beamDot: { width: 16, height: 6, borderRadius: 3, backgroundColor: "#38bdf8" },
  renameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  oldName: { fontSize: 12, textDecorationLine: "line-through", maxWidth: 130 },
  newName: { fontSize: 12.5, fontWeight: "700", maxWidth: 150 },
  extBadge: { backgroundColor: "rgba(16,185,129,0.18)", borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  extText: { fontSize: 10, fontWeight: "700", color: "#10b981" },
  diffBox: { borderRadius: 10, borderWidth: 1, padding: 8 },
  diffText: { fontSize: 11.5, lineHeight: 16, fontWeight: "600" },
  btnRow: { flexDirection: "row", gap: 8 },
  btn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, paddingVertical: 8 },
  whiteBtn: { fontSize: 12, fontWeight: "800", color: "#ffffff" },
  darkBtn: { fontSize: 12, fontWeight: "800", color: "#041018" },
  darkText: { fontSize: 12, fontWeight: "700" },
  undoWrap: { flexDirection: "row", alignItems: "center", gap: 8 },
  undoTrack: { flex: 1, height: 4, borderRadius: 999, overflow: "hidden" },
  undoFill: { width: "100%", height: "100%", backgroundColor: "#38bdf8", borderRadius: 999 },
  undoBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3 },
  undoText: { fontSize: 11.5, fontWeight: "800", color: "#38bdf8" },
});
