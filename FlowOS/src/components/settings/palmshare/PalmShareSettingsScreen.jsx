import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlertCircle, ArrowLeft, Hand, HelpCircle } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useResponsive } from "../../../utils/responsive";
import {
  clearPalmShareHistory,
  getPalmShareStoreSnapshot,
  hydratePalmShareStore,
  setOnboardingDismissed,
  subscribePalmShareStore,
  updatePalmShareSettings,
} from "../../../services/palmshare/core/palmShareStore";
import {
  grabScreenshotFile,
  pickAnyFile,
  pickRecentMediaItem,
} from "../../../services/palmshare/capture/palmShareGrabber";
import {
  cancelActiveTransfer,
  checkPalmSharePermissions,
  connectPeer,
  disconnectPeer,
  getPalmShareState,
  openPalmShareAppSettings,
  requestPalmSharePermissions,
  respondConnection,
  sendFileItem,
  startReceiving,
  startScanning,
  stopSession,
  subscribePalmShareState,
} from "../../../services/palmshare/core/palmShareController";

import {
  checkGestureCameraPermission,
  getGestureState,
  requestGestureCameraPermission,
  startGestureMode,
  stopGestureMode,
  subscribeGestureState,
} from "../../../services/palmshare/capture/palmShareGestureController";

import GestureDetectorBridge from "./GestureDetectorBridge";
import PalmShareOnboardingModal from "./PalmShareOnboardingModal";
import PalmShareModeCard from "./cards/PalmShareModeCard";
import PalmSharePeersCard from "./cards/PalmSharePeersCard";
import PalmSharePermissionsCard from "./cards/PalmSharePermissionsCard";
import PalmShareSecurityCard from "./cards/PalmShareSecurityCard";
import PalmShareHistoryCard from "./cards/PalmShareHistoryCard";

export default function PalmShareSettingsScreen({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const [store, setStore] = useState(getPalmShareStoreSnapshot());
  const [rt, setRt] = useState(getPalmShareState());
  const [gesture, setGesture] = useState(getGestureState());
  const [warnings, setWarnings] = useState([]);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [tab, setTab] = useState("transfer"); // "transfer" | "settings" | "history"

  useEffect(() => {
    hydratePalmShareStore()
      .then((snap) => {
        setStore(snap);
        if (!snap?.settings?.onboardingDismissed) {
          setShowOnboarding(true);
        }
      })
      .catch(() => {});
    checkPalmSharePermissions().catch(() => {});
    checkGestureCameraPermission().catch(() => {});
    const unsubStore = subscribePalmShareStore(setStore);
    const unsubRt = subscribePalmShareState(setRt);
    const unsubGesture = subscribeGestureState(setGesture);
    return () => {
      unsubStore?.();
      unsubRt?.();
      unsubGesture?.();
      if (getGestureState().testOnly) stopGestureMode().catch(() => {});
    };
  }, []);

  const caps = rt.capabilities || {};
  const needsRebuild = !caps.hasEnhancedNearby || !caps.hasStreamingSave || !caps.hasScreenshotToFile;
  const gestureLine = !gesture.active
    ? "Gesture: Off"
    : gesture.engineStatus === "ready"
      ? `Gesture: On · MediaPipe ready${gesture.overlayHint ? ` · ${gesture.overlayHint}` : ""}`
      : gesture.engineStatus === "loading"
        ? "Gesture: Loading MediaPipe…"
        : `Gesture: Unavailable — ${gesture.engineReason || "error"}`;

  const handleToggleGestureMode = async (enabled) => {
    await updatePalmShareSettings({ gestureMode: enabled });
    if (enabled) {
      const res = await startGestureMode({ testOnly: false });
      return Boolean(res?.ok);
    }
    await stopGestureMode();
    return true;
  };

  const handleToggleGestureTest = async () => {
    if (gesture.testOnly) {
      await stopGestureMode();
      if (store.settings.gestureMode) await startGestureMode({ testOnly: false });
      return;
    }
    await startGestureMode({ testOnly: true });
  };

  const handlePickedResult = async (res) => {
    if (!res?.ok) {
      if (!res?.canceled && res?.reason) setWarnings([res.reason]);
      return;
    }
    setWarnings(res.warnings || []);
    await sendFileItem(res.item);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.inner,
          {
            paddingTop: insets.top + 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={onBack}
            style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <View style={styles.flexOne}>
            <Text style={[styles.title, { color: theme.text }]}>PalmShare</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>{rt.statusText}</Text>
          </View>
          <Pressable
            onPress={() => setShowOnboarding(true)}
            style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <HelpCircle size={18} color={theme.accent} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => setShowOnboarding(true)}
          style={[styles.howToRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <HelpCircle size={15} color={theme.accent} />
          <Text style={[styles.howToText, { color: theme.text }]}>How to use PalmShare</Text>
          <Text style={[styles.howToSub, { color: theme.textMuted }]}>8-step guide</Text>
        </Pressable>

        <View style={[styles.gestureStatusPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Hand size={14} color={gesture.engineStatus === "ready" ? "#10b981" : gesture.engineStatus === "unavailable" ? "#f59e0b" : theme.textMuted} />
          <Text style={[styles.gestureStatusText, { color: theme.text }]} numberOfLines={1}>
            {gestureLine}
          </Text>
        </View>

        <GestureDetectorBridge
          theme={theme}
          gestureState={gesture}
          onCloseTest={handleToggleGestureTest}
        />

        {needsRebuild ? (
          <View style={[styles.banner, { backgroundColor: "rgba(245,158,11,0.12)", borderColor: "#f59e0b" }]}>
            <AlertCircle size={15} color="#f59e0b" />
            <Text style={[styles.bannerText, { color: "#fbbf24" }]}>
              Requires updated dev build for full metadata, 64-bit streaming save, cancel & screenshot-to-file.
            </Text>
          </View>
        ) : null}

        {rt.errorText ? (
          <View style={[styles.banner, { backgroundColor: "rgba(239,68,68,0.12)", borderColor: "#ef4444" }]}>
            <AlertCircle size={15} color="#ef4444" />
            <Text style={[styles.bannerText, { color: "#f87171" }]}>{rt.errorText}</Text>
          </View>
        ) : null}

        <View style={styles.tabRow}>
          {[
            { k: "transfer", l: "Transfer" },
            { k: "settings", l: "Settings" },
            { k: "history", l: "History" },
          ].map((it) => {
            const act = tab === it.k;
            return (
              <Pressable key={it.k} onPress={() => setTab(it.k)} style={[styles.tabPill, { backgroundColor: act ? theme.accent : theme.surface, borderColor: act ? theme.accent : theme.border }]}>
                <Text style={[styles.tabText, { color: act ? theme.accentText : theme.text }]}>{it.l}</Text>
              </Pressable>
            );
          })}
        </View>

        {tab === "transfer" ? (
          <>
            <PalmShareModeCard
              theme={theme}
              settings={store.settings}
              mode={rt.mode}
              busy={rt.busy}
              onUpdateSettings={(patch) => updatePalmShareSettings(patch)}
              onStartReceiving={startReceiving}
              onStartScanning={startScanning}
              onStopSession={stopSession}
              onOpenGuide={() => setShowOnboarding(true)}
            />

            <PalmSharePeersCard
              theme={theme}
              peers={rt.peers}
              connectedPeer={rt.connectedPeer}
              incomingRequest={rt.incomingRequest}
              activeTransfer={rt.activeTransfer}
              warnings={warnings}
              onConnectPeer={connectPeer}
              onDisconnectPeer={disconnectPeer}
              onRespondConnection={respondConnection}
              onPickFile={async () => handlePickedResult(await pickAnyFile())}
              onPickMedia={async () => handlePickedResult(await pickRecentMediaItem())}
              onGrabScreenshot={async () => handlePickedResult(await grabScreenshotFile())}
              onCancelTransfer={cancelActiveTransfer}
            />
          </>
        ) : null}

        {tab === "settings" ? (
          <>
            <PalmSharePermissionsCard
              theme={theme}
              permissions={rt.permissions}
              saveSubfolder={store.settings.saveSubfolder}
              onRequestGroup={requestPalmSharePermissions}
              onOpenSettings={openPalmShareAppSettings}
            />

            <PalmShareSecurityCard
              theme={theme}
              settings={store.settings}
              gestureState={gesture}
              onUpdateSettings={(patch) => updatePalmShareSettings(patch)}
              onToggleGestureMode={handleToggleGestureMode}
              onRequestCameraPerm={requestGestureCameraPermission}
              onOpenSettings={openPalmShareAppSettings}
              onToggleGestureTest={handleToggleGestureTest}
            />

            <View style={[styles.learnCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.learnTitle, { color: theme.text }]}>Gesture Shortcuts</Text>
              <Text style={[styles.learnRow, { color: theme.textMuted }]}>Open Palm → Ready to grab</Text>
              <Text style={[styles.learnRow, { color: theme.textMuted }]}>Fist (hold) → Grab item</Text>
              <Text style={[styles.learnRow, { color: theme.textMuted }]}>Open Palm after Fist → Send / Scan peer</Text>
              <Text style={[styles.learnRow, { color: theme.textMuted }]}>Fist during transfer → Cancel immediately</Text>
            </View>
          </>
        ) : null}

        {tab === "history" ? (
          <PalmShareHistoryCard
            theme={theme}
            history={store.history}
            onClearHistory={clearPalmShareHistory}
          />
        ) : null}
      </ScrollView>

      <PalmShareOnboardingModal
        visible={showOnboarding}
        theme={theme}
        permissions={rt.permissions}
        gestureModeEnabled={Boolean(store.settings.gestureMode)}
        onClose={() => setShowOnboarding(false)}
        onSetDismissed={(d) => setOnboardingDismissed(d)}
        onStartPalmShare={() => updatePalmShareSettings({ enabled: true })}
        onRequestPermissions={() => requestPalmSharePermissions("all")}
        onEnableGestureMode={() => handleToggleGestureMode(true)}
        onOpenGestureTest={() => startGestureMode({ testOnly: true })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 2 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  flexOne: { flex: 1 },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 12, marginTop: 1 },
  banner: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderRadius: 14, borderWidth: 1, padding: 11 },
  bannerText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "600" },
  gestureStatusPill: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  gestureStatusText: { flex: 1, fontSize: 12, fontWeight: "600" },
  learnCard: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 4 },
  learnTitle: { fontSize: 13.5, fontWeight: "700", marginBottom: 2 },
  learnRow: { fontSize: 12, lineHeight: 17 },
  howToRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9 },
  howToText: { flex: 1, fontSize: 12.5, fontWeight: "700" },
  howToSub: { fontSize: 11.5, fontWeight: "600" },
  tabRow: { flexDirection: "row", gap: 8 },
  tabPill: { flex: 1, paddingVertical: 9, borderRadius: 12, borderWidth: 1, alignItems: "center" },
  tabText: { fontSize: 12.5, fontWeight: "700" },
});
