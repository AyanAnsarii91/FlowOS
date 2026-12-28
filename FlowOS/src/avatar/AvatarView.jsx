import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { AlertTriangle, RotateCw } from "lucide-react-native";

import { buildVrmViewerHtml } from "./vrmViewerHtml";
import { useLipSync } from "./useLipSync";
import { getCharacterById } from "./characters";
import { consumePendingAvatarEmote, subscribeAvatarCommands } from "./bridge/emoteDispatcher";
import { useSessionStore } from "../store/useSessionStore";

const CHUNK_SIZE = 512 * 1024; // 512 KB base64 chunks to keep bridge responsive

const readAssetBase64 = async (vrmSource, label = "avatar") => {
  const asset = Asset.fromModule(vrmSource);
  if (!asset.downloaded) {
    await asset.downloadAsync();
  }
  const uri = asset.localUri || asset.uri;
  if (!uri) throw new Error(`Unable to resolve local ${label} VRM URI.`);

  // SDK 58 File API first, with graceful legacy fallback
  try {
    const file = new File(uri);
    if (typeof file.base64 === "function") {
      return await file.base64();
    }
  } catch {
    // Fallback below
  }

  const LegacyFS = require("expo-file-system/legacy");
  return LegacyFS.readAsStringAsync(uri, { encoding: LegacyFS.EncodingType.Base64 });
};

const AvatarView = forwardRef(function AvatarView({ bgColor = "#0d1117", onStatusChange }, ref) {
  const webViewRef = useRef(null);
  const loadedCharIdRef = useRef(null);
  const selectedCharacterId = useSessionStore((s) => s.selectedCharacterId);
  const avatarPrefs = useSessionStore((s) => s.avatarPrefs);
  const character = useMemo(() => getCharacterById(selectedCharacterId), [selectedCharacterId]);
  const [viewerReady, setViewerReady] = useState(false);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState("Initializing 3D viewer…");
  const [errorMsg, setErrorMsg] = useState(null);
  const [retryKey, setRetryKey] = useState(0);

  const html = useMemo(() => buildVrmViewerHtml(bgColor), [bgColor]);

  useLipSync({ webViewRef, isReady: modelLoaded });

  const injectDispatch = useCallback((msg) => {
    webViewRef.current?.injectJavaScript(`window.FlowAvatar && window.FlowAvatar.dispatch(${JSON.stringify(msg)}); true;`);
  }, []);

  useEffect(() => {
    if (!modelLoaded) return undefined;
    if (avatarPrefs) injectDispatch({ type: "SET_AVATAR_PREFS", prefs: avatarPrefs });
    const pending = consumePendingAvatarEmote();
    if (pending) injectDispatch(pending);
    return subscribeAvatarCommands((cmd) => injectDispatch(cmd));
  }, [modelLoaded, avatarPrefs, injectDispatch]);

  useImperativeHandle(ref, () => ({
    resetCamera: () => {
      webViewRef.current?.injectJavaScript("window.FlowAvatar && window.FlowAvatar.resetCamera(); true;");
    },
    setEmotion: (emotion) => {
      webViewRef.current?.injectJavaScript(`window.FlowAvatar && window.FlowAvatar.setEmotion(${JSON.stringify(emotion)}); true;`);
    },
    playEmote: (emoteId, opts = {}) => injectDispatch({ type: "PLAY_EMOTE", emoteId, opts }),
    stopEmote: () => injectDispatch({ type: "STOP_EMOTE" }),
    setCameraPreviewMode: (active) => injectDispatch({ type: "SET_CAMERA_PREVIEW_MODE", active: Boolean(active) }),
    setRenderPaused: (paused) => injectDispatch({ type: "SET_RENDER_PAUSED", paused: Boolean(paused) }),
  }));

  const streamVrmIntoWebView = useCallback(async () => {
    try {
      setErrorMsg(null);
      setModelLoaded(false);
      setProgress(5);
      setStatusText(`Reading ${character.name} avatar (16.8 MB)…`);

      const base64 = await readAssetBase64(character.vrmSource, character.name);
      const totalChunks = Math.ceil(base64.length / CHUNK_SIZE);
      setProgress(18);
      setStatusText("Streaming model to 3D engine…");

      webViewRef.current?.injectJavaScript(`window.FlowAvatar && window.FlowAvatar.beginChunkedVrmLoad(${totalChunks}); true;`);

      for (let i = 0; i < totalChunks; i += 1) {
        const start = i * CHUNK_SIZE;
        const chunk = base64.slice(start, start + CHUNK_SIZE);
        webViewRef.current?.injectJavaScript(`window.FlowAvatar && window.FlowAvatar.appendVrmChunk(${JSON.stringify(chunk)}); true;`);
        // Yield briefly every 2 chunks so React Native animations stay silky smooth
        if (i % 2 === 1) {
          await new Promise((r) => setTimeout(r, 12));
        }
      }

      webViewRef.current?.injectJavaScript("window.FlowAvatar && window.FlowAvatar.finalizeChunkedVrmLoad(); true;");
    } catch (err) {
      const msg = err?.message || "Failed to load avatar asset.";
      setErrorMsg(msg);
      onStatusChange?.("error");
    }
  }, [character, onStatusChange]);

  useEffect(() => {
    if (viewerReady && loadedCharIdRef.current !== character.id) {
      loadedCharIdRef.current = character.id;
      streamVrmIntoWebView();
    }
  }, [viewerReady, character.id, streamVrmIntoWebView]);

  const handleMessage = (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === "ready") {
        setViewerReady(true);
      } else if (data.type === "status") {
        if (data.message) setStatusText(data.message);
        if (typeof data.progress === "number") setProgress(data.progress);
      } else if (data.type === "progress") {
        if (typeof data.progress === "number") setProgress(data.progress);
      } else if (data.type === "loaded") {
        setProgress(100);
        setModelLoaded(true);
        onStatusChange?.("loaded");
      } else if (data.type === "error") {
        setErrorMsg(data.message || "3D viewer error.");
        onStatusChange?.("error");
      } else if (data.type === "log") {
        if (data.level === "error") console.error("[AvatarWebView]", data.message);
        else console.warn("[AvatarWebView]", data.message);
      }
    } catch {
      // Ignore non-JSON messages
    }
  };

  const handleRetry = () => {
    loadedCharIdRef.current = null;
    setViewerReady(false);
    setModelLoaded(false);
    setErrorMsg(null);
    setProgress(0);
    setStatusText("Retrying 3D viewer…");
    setRetryKey((k) => k + 1);
  };

  return (
    <View style={[styles.container, { backgroundColor: bgColor }]}>
      <WebView
        key={retryKey}
        ref={webViewRef}
        source={{ html }}
        style={styles.webview}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        allowUniversalAccessFromFileURLs
        mixedContentMode="always"
        scrollEnabled={false}
        overScrollMode="never"
        onMessage={handleMessage}
        onError={(e) => setErrorMsg(e.nativeEvent?.description || "WebView failed to load.")}
      />

      {!modelLoaded && !errorMsg ? (
        <View style={[styles.overlay, { backgroundColor: bgColor }]}>
          <ActivityIndicator size="large" color="#38bdf8" />
          <Text style={styles.statusText}>{statusText}</Text>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${Math.max(4, Math.min(100, progress))}%` }]} />
          </View>
          <Text style={styles.pctText}>{Math.round(progress)}%</Text>
        </View>
      ) : null}

      {errorMsg ? (
        <View style={[styles.overlay, { backgroundColor: bgColor }]}>
          <AlertTriangle size={34} color="#f87171" />
          <Text style={styles.errorTitle}>Could not load 3D Avatar</Text>
          <Text style={styles.errorMsg}>{errorMsg}</Text>
          <Pressable onPress={handleRetry} style={styles.retryBtn}>
            <RotateCw size={15} color="#041018" />
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});

export default AvatarView;

const styles = StyleSheet.create({
  container: { flex: 1, overflow: "hidden" },
  webview: { flex: 1, backgroundColor: "transparent" },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 12,
  },
  statusText: { color: "#cbd5e1", fontSize: 13, fontWeight: "600", textAlign: "center" },
  barTrack: {
    width: "72%",
    maxWidth: 260,
    height: 6,
    borderRadius: 4,
    backgroundColor: "rgba(148, 163, 184, 0.2)",
    overflow: "hidden",
  },
  barFill: { height: "100%", borderRadius: 4, backgroundColor: "#38bdf8" },
  pctText: { color: "#38bdf8", fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  errorTitle: { color: "#f8fafc", fontSize: 17, fontWeight: "700" },
  errorMsg: { color: "#94a3b8", fontSize: 12, textAlign: "center", lineHeight: 18 },
  retryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: "#38bdf8",
    marginTop: 6,
  },
  retryText: { color: "#041018", fontSize: 14, fontWeight: "700" },
});
