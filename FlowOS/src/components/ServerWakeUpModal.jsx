import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Cloud, RefreshCw, WifiOff } from "lucide-react-native";

import { API_BASE_URL, HEALTH_URL } from "../config/apiConfig";
import { isOfflineOnlySync } from "../services/offline/core/offlineModeStore";

const SHOW_DELAY_MS = 1500;
const REQUEST_TIMEOUT_MS = 35000;
const RETRY_DELAY_MS = 2500;
const FALLBACK_AFTER_SEC = 55;
const TARGET_WAKE_SEC = 25;

const SUBTITLES = [
  "Connecting securely...",
  "Warming up AI engine...",
  "Almost ready...",
];

const getHealthUrls = () => {
  return API_BASE_URL ? [HEALTH_URL, `${API_BASE_URL}/`] : [];
};

function RippleRing({ delayMs }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(
      delayMs,
      withRepeat(
        withTiming(1, { duration: 2400, easing: Easing.out(Easing.ease) }),
        -1,
        false
      )
    );
  }, [delayMs, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: (1 - progress.value) * 0.45,
    transform: [{ scale: 0.75 + progress.value * 1.15 }],
  }));

  return <Animated.View style={[styles.rippleRing, animatedStyle]} />;
}

export default function ServerWakeUpModal({ forceShow = false }) {
  const shouldRun = Boolean(forceShow) || (!__DEV__ && !isOfflineOnlySync());

  const [visible, setVisible] = useState(Boolean(forceShow));
  const [dismissed, setDismissed] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [subtitleIdx, setSubtitleIdx] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const [attemptKey, setAttemptKey] = useState(0);

  const opacity = useSharedValue(forceShow ? 1 : 0);
  const barProgress = useSharedValue(0);
  const activeRef = useRef(true);
  const abortRef = useRef(null);

  const fadeOutAndUnmount = useCallback(() => {
    barProgress.value = withTiming(1, { duration: 220 });
    opacity.value = withTiming(0, { duration: 360 }, (finished) => {
      if (finished) runOnJS(setDismissed)(true);
    });
  }, [barProgress, opacity]);

  const handleContinueOffline = useCallback(() => {
    activeRef.current = false;
    abortRef.current?.abort();
    fadeOutAndUnmount();
  }, [fadeOutAndUnmount]);

  const handleRetry = useCallback(() => {
    setTimedOut(false);
    setElapsedSec(0);
    setSubtitleIdx(0);
    barProgress.value = 0;
    activeRef.current = true;
    setAttemptKey((k) => k + 1);
  }, [barProgress]);

  useEffect(() => {
    if (!shouldRun || dismissed) return undefined;

    activeRef.current = true;
    const urls = getHealthUrls();
    const startMs = Date.now();
    let showTimer = null;
    let retryTimer = null;

    const reveal = () => {
      setVisible(true);
      opacity.value = withTiming(1, { duration: 320 });
    };

    if (forceShow) {
      reveal();
    } else {
      showTimer = setTimeout(() => {
        if (activeRef.current) reveal();
      }, SHOW_DELAY_MS);
    }

    const tickInterval = setInterval(() => {
      if (!activeRef.current) return;
      const secs = Math.floor((Date.now() - startMs) / 1000);
      setElapsedSec(secs);
      setSubtitleIdx(Math.floor(secs / 3.5) % SUBTITLES.length);
      const ratio = Math.min(0.94, secs / TARGET_WAKE_SEC);
      barProgress.value = withTiming(ratio, { duration: 900, easing: Easing.out(Easing.quad) });
      if (secs >= FALLBACK_AFTER_SEC) {
        setTimedOut(true);
      }
    }, 1000);

    const pingOnce = async (url) => {
      const controller = new AbortController();
      abortRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(url, { method: "GET", signal: controller.signal });
        return res.ok;
      } catch {
        return false;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const runHealthLoop = async () => {
      if (!urls.length) {
        setTimedOut(true);
        return;
      }
      while (activeRef.current) {
        let ok = await pingOnce(urls[0]);
        if (!ok && activeRef.current && urls[1]) {
          ok = await pingOnce(urls[1]);
        }
        if (!activeRef.current) return;
        if (ok) {
          activeRef.current = false;
          if (showTimer) clearTimeout(showTimer);
          if (forceShow) {
            fadeOutAndUnmount();
          } else if (Date.now() - startMs < SHOW_DELAY_MS) {
            setDismissed(true);
          } else {
            fadeOutAndUnmount();
          }
          return;
        }
        await new Promise((resolve) => {
          retryTimer = setTimeout(resolve, RETRY_DELAY_MS);
        });
      }
    };

    if (!forceShow) {
      runHealthLoop();
    }

    return () => {
      activeRef.current = false;
      abortRef.current?.abort();
      if (showTimer) clearTimeout(showTimer);
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(tickInterval);
    };
  }, [attemptKey, barProgress, dismissed, fadeOutAndUnmount, forceShow, opacity, shouldRun]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const progressFillStyle = useAnimatedStyle(() => ({
    width: `${Math.max(4, barProgress.value * 100)}%`,
  }));

  if (!shouldRun || dismissed || !visible) return null;

  return (
    <Animated.View style={[styles.overlay, containerStyle]} pointerEvents="auto">
      <BlurView intensity={65} tint="light" style={StyleSheet.absoluteFill} />
      <View style={styles.tintBackdrop} />

      <View style={styles.card}>
        <View style={styles.iconStage}>
          {!timedOut && (
            <>
              <RippleRing delayMs={0} />
              <RippleRing delayMs={800} />
              <RippleRing delayMs={1600} />
            </>
          )}
          <View style={[styles.iconBadge, timedOut && styles.iconBadgeWarn]}>
            {timedOut ? (
              <WifiOff size={28} color="#0284C7" strokeWidth={2} />
            ) : (
              <Cloud size={28} color="#0EA5E9" strokeWidth={2} />
            )}
          </View>
        </View>

        <Text style={styles.title}>
          {timedOut ? "Server is taking longer than usual" : "Waking up FlowOS server..."}
        </Text>
        <Text style={styles.subtitle}>
          {timedOut
            ? "You can retry connecting or continue using offline features."
            : SUBTITLES[subtitleIdx]}
        </Text>

        {!timedOut && (
          <View style={styles.progressSection}>
            <View style={styles.progressTrack}>
              <Animated.View style={[styles.progressFill, progressFillStyle]} />
            </View>
            <View style={styles.timerRow}>
              <Text style={styles.timerText}>Elapsed</Text>
              <Text style={styles.timerValue}>{elapsedSec}s</Text>
            </View>
          </View>
        )}

        {timedOut && (
          <View style={styles.actionsRow}>
            <Pressable
              onPress={handleRetry}
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
            >
              <RefreshCw size={15} color="#FFFFFF" strokeWidth={2.2} />
              <Text style={styles.primaryBtnText}>Retry</Text>
            </Pressable>
            <Pressable
              onPress={handleContinueOffline}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.btnPressed]}
            >
              <Text style={styles.secondaryBtnText}>Continue Offline</Text>
            </Pressable>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  tintBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(244, 252, 253, 0.78)",
  },
  card: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.3)",
    paddingHorizontal: 24,
    paddingVertical: 30,
    alignItems: "center",
    shadowColor: "#0EA5E9",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.14,
    shadowRadius: 28,
    elevation: 10,
  },
  iconStage: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  rippleRing: {
    position: "absolute",
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: "#38BDF8",
    backgroundColor: "rgba(56, 189, 248, 0.12)",
  },
  iconBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "rgba(224, 247, 250, 0.95)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  iconBadgeWarn: {
    backgroundColor: "rgba(224, 242, 254, 0.95)",
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13.5,
    color: "#475569",
    textAlign: "center",
    lineHeight: 19,
    minHeight: 20,
  },
  progressSection: {
    width: "100%",
    marginTop: 22,
  },
  progressTrack: {
    width: "100%",
    height: 6,
    borderRadius: 999,
    backgroundColor: "rgba(56, 189, 248, 0.18)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: "#0EA5E9",
  },
  timerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
  },
  timerText: {
    fontSize: 12,
    color: "#64748B",
  },
  timerValue: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0284C7",
  },
  actionsRow: {
    width: "100%",
    marginTop: 22,
    gap: 10,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0EA5E9",
    borderRadius: 14,
    paddingVertical: 12,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  secondaryBtn: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
    backgroundColor: "rgba(240, 249, 255, 0.8)",
    paddingVertical: 11,
  },
  secondaryBtnText: {
    color: "#0369A1",
    fontSize: 14,
    fontWeight: "600",
  },
  btnPressed: {
    opacity: 0.78,
  },
});
