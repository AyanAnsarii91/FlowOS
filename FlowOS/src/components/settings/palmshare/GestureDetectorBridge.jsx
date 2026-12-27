import { useEffect, useMemo, useRef } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { X } from "lucide-react-native";

import { buildGestureDetectorHtml } from "../../../services/palmshare/capture/gestureDetector";
import {
  handleGestureDetectionMessage,
  registerGestureWebViewInjector,
  setGestureEngineStatus,
} from "../../../services/palmshare/capture/palmShareGestureController";

const GESTURE_LABELS = {
  open_palm: "✋ Open Palm",
  fist: "✊ Fist",
  release: "👐 Release",
  none: "None",
  unavailable: "Unavailable",
};

export default function GestureDetectorBridge({ theme, gestureState, onCloseTest }) {
  const webViewRef = useRef(null);
  const html = useMemo(() => buildGestureDetectorHtml(), []);

  useEffect(() => {
    if (!gestureState.active) return undefined;
    return registerGestureWebViewInjector((base64, ts) => {
      if (!webViewRef.current || !base64) return;
      const js = `window.FlowGesture && window.FlowGesture.detect(${JSON.stringify(base64)}, ${Number(ts) || Date.now()}); true;`;
      webViewRef.current.injectJavaScript(js);
    });
  }, [gestureState.active]);

  if (!gestureState.active) return null;

  const label = GESTURE_LABELS[gestureState.currentGesture] || "None";
  const pct = Math.round((Number(gestureState.confidence) || 0) * 100);

  return (
    <>
      <View style={styles.hiddenWebView} pointerEvents="none">
        <WebView
          ref={webViewRef}
          source={{ html, baseUrl: "https://cdn.jsdelivr.net" }}
          originWhitelist={["*"]}
          javaScriptEnabled
          domStorageEnabled
          mixedContentMode="always"
          onMessage={(evt) => {
            try {
              const parsed = JSON.parse(evt?.nativeEvent?.data || "{}");
              handleGestureDetectionMessage(parsed);
            } catch { /* safe ignore */ }
          }}
          onError={(evt) => {
            setGestureEngineStatus(
              "unavailable",
              evt?.nativeEvent?.description || "webview_error"
            );
          }}
          onHttpError={(evt) => {
            setGestureEngineStatus(
              "unavailable",
              `http_${evt?.nativeEvent?.statusCode || "error"}`
            );
          }}
        />
      </View>

      {gestureState.testOnly ? (
        <View style={[styles.testCard, { backgroundColor: theme.surface, borderColor: "#38bdf8" }]}>
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: theme.text }]}>Gesture Test Preview</Text>
            <Pressable onPress={onCloseTest} style={styles.closeBtn}>
              <X size={15} color={theme.text} />
            </Pressable>
          </View>
          <View style={[styles.previewBox, { backgroundColor: "#0b1120", borderColor: theme.border }]}>
            {gestureState.previewFrameBase64 ? (
              <Image
                source={{ uri: `data:image/jpeg;base64,${gestureState.previewFrameBase64}` }}
                style={styles.previewImg}
                resizeMode="cover"
              />
            ) : (
              <Text style={[styles.waitText, { color: theme.textMuted }]}>
                Waiting for front camera frame…
              </Text>
            )}
          </View>
          <View style={styles.statusRow}>
            <Text style={styles.gestureBadge}>{label}</Text>
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              {gestureState.engineStatus === "ready"
                ? `${pct}% · MediaPipe ready`
                : gestureState.engineStatus === "loading"
                  ? "Loading MediaPipe…"
                  : `Unavailable (${gestureState.engineReason || "error"})`}
            </Text>
          </View>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  hiddenWebView: { width: 1, height: 1, opacity: 0, position: "absolute", top: -10, left: -10 },
  testCard: { borderRadius: 16, borderWidth: 1, padding: 12, gap: 8 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 13.5, fontWeight: "700" },
  closeBtn: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(148,163,184,0.18)" },
  previewBox: { width: "100%", height: 170, borderRadius: 12, borderWidth: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  previewImg: { width: "100%", height: "100%", transform: [{ scaleX: -1 }] },
  waitText: { fontSize: 12 },
  statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  gestureBadge: { fontSize: 14, fontWeight: "800", color: "#38bdf8" },
  meta: { fontSize: 11.5, fontWeight: "600" },
});
