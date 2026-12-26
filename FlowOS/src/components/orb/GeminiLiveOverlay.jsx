import { memo, useEffect, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  Camera,
  Captions,
  CaptionsOff,
  Mic,
  MicOff,
  MonitorUp,
  MoreVertical,
  Plus,
  RefreshCw,
  ScanEye,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react-native";

import OrbVisualizer from "./OrbVisualizer";
import { askAboutScreen } from "../../services/ai/visionClient";
import { getLatestLiveFrame, subscribeLiveFrame } from "../../services/ai/liveFrameCache";
import { stopNativeSpeech } from "../../services/native/voice/voiceService";

/** Isolated preview layer so JPEG frame ticks never re-render HUD controls or orb. */
const LivePreviewCanvas = memo(function LivePreviewCanvas({ active, preferredSource }) {
  const [frameUri, setFrameUri] = useState(null);

  useEffect(() => {
    if (!active) {
      setFrameUri(null);
      return undefined;
    }
    const initial = getLatestLiveFrame(preferredSource);
    if (initial?.base64) {
      setFrameUri(`data:image/jpeg;base64,${initial.base64}`);
    }
    const unsub = subscribeLiveFrame((entry) => {
      if (!entry?.base64) {
        setFrameUri(null);
        return;
      }
      if (preferredSource && entry.source !== preferredSource) return;
      setFrameUri(`data:image/jpeg;base64,${entry.base64}`);
    });
    return () => {
      unsub();
      setFrameUri(null);
    };
  }, [active, preferredSource]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {frameUri ? (
        <Image source={{ uri: frameUri }} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={0} />
      ) : (
        <LinearGradient colors={["#071826", "#0b2436", "#040d15"]} style={StyleSheet.absoluteFill} />
      )}
    </View>
  );
});

/**
 * Gemini Live-style true full-screen Modal HUD rendered above FlowScreen and FloatingTabBar.
 * Zero standby bleed-through, strict pointerEvents isolation, and throttled preview rendering.
 */
export default function GeminiLiveOverlay({
  visible,
  screenActive,
  camActive,
  facing = "back",
  orbState = "idle",
  captionText = "",
  isMuted = false,
  onToggleMute,
  onWake,
  onToggleCamera,
  onToggleScreen,
  onFlipCamera,
  onStopAll,
  onSimulateAlert,
  onTestFriend,
}) {
  const insets = useSafeAreaInsets();
  const [showCaptions, setShowCaptions] = useState(true);
  const [audioMuted, setAudioMuted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanCaption, setScanCaption] = useState("");

  useEffect(() => {
    if (!visible) {
      setMenuOpen(false);
      setScanCaption("");
      setScanning(false);
    }
  }, [visible]);

  if (!visible) return null;

  const preferredSource = camActive ? "camera" : "screen";
  const activeCaption = scanCaption || captionText;
  const activeStatus = screenActive ? "Screen live" : "Camera live";

  const handleScan = async () => {
    if (scanning) return;
    Haptics.selectionAsync();
    setScanning(true);
    try {
      const res = await askAboutScreen("Briefly describe what is currently visible.", {
        preferredSource,
      });
      setScanCaption(res?.ok && res?.answer ? res.answer : res?.reason || "Could not scan frame.");
      setShowCaptions(true);
    } finally {
      setScanning(false);
    }
  };

  const handleAudioToggle = () => {
    Haptics.selectionAsync();
    const next = !audioMuted;
    setAudioMuted(next);
    if (next) stopNativeSpeech().catch(() => {});
  };

  const closeMenuAnd = (fn) => {
    setMenuOpen(false);
    fn?.();
  };

  return (
    <Modal
      visible={visible}
      transparent={false}
      statusBarTranslucent
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={onStopAll}
    >
      <View style={styles.root}>
        {/* Full-bleed non-interactive preview canvas */}
        <LivePreviewCanvas active={visible} preferredSource={preferredSource} />

        {/* Subtle non-interactive scrims */}
        <LinearGradient
          colors={["rgba(4,10,18,0.74)", "rgba(4,10,18,0.16)", "transparent"]}
          style={styles.topScrim}
          pointerEvents="none"
        />
        <LinearGradient
          colors={["transparent", "rgba(4,10,18,0.42)", "rgba(4,10,18,0.9)"]}
          style={styles.bottomScrim}
          pointerEvents="none"
        />

        {/* Backdrop to dismiss overflow menu cleanly on outside tap */}
        {menuOpen ? (
          <Pressable style={styles.menuBackdrop} onPress={() => setMenuOpen(false)} />
        ) : null}

        {/* Top floating bar */}
        <View pointerEvents="box-none" style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
          <View style={styles.cluster}>
            <Pressable
              hitSlop={8}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onStopAll?.(); }}
              style={({ pressed }) => [styles.circleBtn, pressed && styles.pressed]}
            >
              <X size={18} color="#f1f5f9" />
            </Pressable>
            <Pressable
              hitSlop={8}
              onPress={handleScan}
              style={({ pressed }) => [styles.circleBtn, scanning && styles.scanningBtn, pressed && styles.pressed]}
            >
              {scanning ? <ActivityIndicator size="small" color="#22d3ee" /> : <ScanEye size={17} color="#22d3ee" />}
            </Pressable>
          </View>

          <View style={styles.statusPill}>
            <View style={[styles.liveDot, { backgroundColor: screenActive ? "#22d3ee" : "#34d399" }]} />
            <Text style={styles.statusText} numberOfLines={1}>{activeStatus}</Text>
            <Pressable
              hitSlop={8}
              onPress={() => { Haptics.selectionAsync(); onStopAll?.(); }}
              style={({ pressed }) => [styles.stopChip, pressed && styles.pressed]}
            >
              <Square size={8} color="#fff" fill="#fff" />
              <Text style={styles.stopChipText}>Stop</Text>
            </Pressable>
          </View>

          <View style={styles.rightPill}>
            <Pressable hitSlop={6} onPress={() => { Haptics.selectionAsync(); setShowCaptions((v) => !v); }} style={styles.miniBtn}>
              {showCaptions ? <Captions size={16} color="#e2e8f0" /> : <CaptionsOff size={16} color="#94a3b8" />}
            </Pressable>
            <Pressable hitSlop={6} onPress={handleAudioToggle} style={styles.miniBtn}>
              {audioMuted ? <VolumeX size={16} color="#f87171" /> : <Volume2 size={16} color="#e2e8f0" />}
            </Pressable>
            <Pressable hitSlop={6} onPress={() => { Haptics.selectionAsync(); setMenuOpen((v) => !v); }} style={styles.miniBtn}>
              <MoreVertical size={16} color="#e2e8f0" />
            </Pressable>
          </View>
        </View>

        {/* Overflow menu */}
        {menuOpen ? (
          <View style={[styles.overflowMenu, { top: insets.top + 58 }]}>
            {camActive ? (
              <Pressable style={styles.menuItem} onPress={() => closeMenuAnd(onFlipCamera)}>
                <RefreshCw size={14} color="#22d3ee" />
                <Text style={styles.menuText}>Flip camera ({facing})</Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.menuItem} onPress={() => closeMenuAnd(onToggleScreen)}>
              <MonitorUp size={14} color="#22d3ee" />
              <Text style={styles.menuText}>{screenActive ? "Stop Screen Share" : "Switch to Screen Share"}</Text>
            </Pressable>
            <Pressable style={styles.menuItem} onPress={() => closeMenuAnd(onToggleCamera)}>
              <Camera size={14} color="#22d3ee" />
              <Text style={styles.menuText}>{camActive ? "Stop Camera" : "Switch to Camera"}</Text>
            </Pressable>
            <Pressable style={styles.menuItem} onPress={() => closeMenuAnd(onSimulateAlert)}>
              <Text style={styles.menuText}>Simulate Alert</Text>
            </Pressable>
            <Pressable style={styles.menuItem} onPress={() => closeMenuAnd(onTestFriend)}>
              <Text style={styles.menuText}>Test Friend</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Bottom caption card + glowing orb + capsule dock */}
        <View pointerEvents="box-none" style={[styles.bottomZone, { paddingBottom: Math.max(insets.bottom, 14) + 14 }]}>
          {showCaptions && activeCaption ? (
            <View style={styles.captionCard} pointerEvents="none">
              <Text style={styles.captionText} numberOfLines={3}>
                {activeCaption}
              </Text>
            </View>
          ) : null}

          <OrbVisualizer orbState={orbState} size={84} isDark onPress={() => { Haptics.selectionAsync(); onWake?.(); }} />

          <View style={styles.dock}>
            <Pressable hitSlop={8} onPress={() => { Haptics.selectionAsync(); setMenuOpen((v) => !v); }} style={({ pressed }) => [styles.dockBtn, pressed && styles.pressed]}>
              <Plus size={18} color="#e2e8f0" />
            </Pressable>
            <Pressable
              hitSlop={8}
              onPress={() => { Haptics.selectionAsync(); onToggleCamera?.(); }}
              onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onFlipCamera?.(); }}
              style={({ pressed }) => [styles.dockBtn, camActive && styles.dockBtnActive, pressed && styles.pressed]}
            >
              <Camera size={17} color={camActive ? "#041018" : "#e2e8f0"} />
            </Pressable>
            <Pressable hitSlop={8} onPress={() => { Haptics.selectionAsync(); onWake?.(); }} style={({ pressed }) => [styles.askTrigger, pressed && styles.pressed]}>
              <Text style={styles.askText}>Ask Flow</Text>
            </Pressable>
            <Pressable hitSlop={8} onPress={() => { Haptics.selectionAsync(); onToggleMute?.(); }} style={({ pressed }) => [styles.dockBtn, isMuted && styles.dockBtnWarn, pressed && styles.pressed]}>
              {isMuted ? <MicOff size={17} color="#fca5a5" /> : <Mic size={17} color="#e2e8f0" />}
            </Pressable>
            <Pressable hitSlop={8} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onStopAll?.(); }} style={({ pressed }) => [styles.dockCloseBtn, pressed && styles.pressed]}>
              <X size={18} color="#fecaca" />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#040d15", justifyContent: "space-between" },
  topScrim: { position: "absolute", top: 0, left: 0, right: 0, height: 150, zIndex: 2 },
  bottomScrim: { position: "absolute", bottom: 0, left: 0, right: 0, height: 280, zIndex: 2 },
  menuBackdrop: { ...StyleSheet.absoluteFillObject, zIndex: 25, elevation: 25 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, gap: 8, zIndex: 20, elevation: 20 },
  cluster: { flexDirection: "row", alignItems: "center", gap: 8 },
  circleBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(10,16,28,0.72)", borderWidth: 1, borderColor: "rgba(34,211,238,0.34)", alignItems: "center", justifyContent: "center" },
  scanningBtn: { borderColor: "#22d3ee" },
  statusPill: { flexShrink: 1, maxWidth: 162, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(10,16,28,0.78)", borderWidth: 1, borderColor: "rgba(34,211,238,0.3)", borderRadius: 999, paddingLeft: 10, paddingRight: 5, paddingVertical: 5 },
  liveDot: { width: 7, height: 7, borderRadius: 3.5 },
  statusText: { color: "#e0f7fa", fontSize: 11, fontWeight: "700" },
  stopChip: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#ef4444", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  stopChipText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  rightPill: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(10,16,28,0.72)", borderWidth: 1, borderColor: "rgba(148,163,184,0.28)", borderRadius: 999, paddingHorizontal: 4, paddingVertical: 2 },
  miniBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  overflowMenu: { position: "absolute", right: 14, zIndex: 30, elevation: 30, backgroundColor: "rgba(8,14,26,0.95)", borderWidth: 1, borderColor: "rgba(34,211,238,0.36)", borderRadius: 14, paddingVertical: 6, minWidth: 196 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 11 },
  menuText: { color: "#e2e8f0", fontSize: 13, fontWeight: "600" },
  bottomZone: { alignItems: "center", gap: 12, paddingHorizontal: 16, zIndex: 20, elevation: 20 },
  captionCard: { backgroundColor: "rgba(8,14,26,0.78)", borderWidth: 1, borderColor: "rgba(34,211,238,0.28)", borderRadius: 16, paddingHorizontal: 15, paddingVertical: 9, maxWidth: "92%" },
  captionText: { color: "#f1f5f9", fontSize: 13, fontWeight: "500", textAlign: "center", lineHeight: 18 },
  dock: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(8,14,26,0.88)", borderWidth: 1.5, borderColor: "rgba(34,211,238,0.52)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 7, shadowColor: "#22d3ee", shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 24 },
  dockBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center" },
  dockBtnActive: { backgroundColor: "#22d3ee" },
  dockBtnWarn: { backgroundColor: "rgba(220,38,38,0.3)" },
  dockCloseBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(185,28,28,0.62)", alignItems: "center", justifyContent: "center" },
  askTrigger: { paddingHorizontal: 16, paddingVertical: 9 },
  askText: { color: "#e0f7fa", fontSize: 14, fontWeight: "700", letterSpacing: 0.3 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.95 }] },
});
