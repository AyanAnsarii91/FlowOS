import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

const ORB_THEME = {
  idle: {
    colors: ["#1e3a8a", "#0f766e", "#0c1528"],
    lightColors: ["#0284c7", "#14b8a6", "#1e3a8a"],
    glow: "rgba(56, 189, 248, 0.24)",
    ring: "rgba(56, 189, 248, 0.38)",
    pulseMs: 2600,
    maxScale: 1.07,
  },
  listening: {
    colors: ["#06b6d4", "#0284c7", "#0a2540"],
    lightColors: ["#06b6d4", "#0284c7", "#0369a1"],
    glow: "rgba(34, 211, 238, 0.42)",
    ring: "rgba(14, 165, 233, 0.65)",
    pulseMs: 1250,
    maxScale: 1.13,
  },
  speaking: {
    colors: ["#8b5cf6", "#38bdf8", "#1e1b4b"],
    lightColors: ["#7c3aed", "#0ea5e9", "#4f46e5"],
    glow: "rgba(139, 92, 246, 0.44)",
    ring: "rgba(139, 92, 246, 0.68)",
    pulseMs: 850,
    maxScale: 1.16,
  },
  alert: {
    colors: ["#ef4444", "#f59e0b", "#450a0a"],
    lightColors: ["#dc2626", "#f59e0b", "#991b1b"],
    glow: "rgba(239, 68, 68, 0.48)",
    ring: "rgba(245, 158, 11, 0.85)",
    pulseMs: 560,
    maxScale: 1.2,
  },
};

export default function OrbVisualizer({
  orbState = "idle",
  size = 240,
  isDark = true,
  onPress,
}) {
  const palette = ORB_THEME[orbState] || ORB_THEME.idle;
  const gradientColors = isDark ? palette.colors : palette.lightColors;

  const coreSize = Math.round(size * 0.62);
  const haloSize = Math.round(size * 0.82);
  const innerSize = Math.round(coreSize * 0.3);

  const coreScale = useSharedValue(1);
  const haloScale = useSharedValue(1);
  const haloOpacity = useSharedValue(0.35);

  useEffect(() => {
    cancelAnimation(coreScale);
    cancelAnimation(haloScale);
    cancelAnimation(haloOpacity);

    const ease = Easing.inOut(Easing.sin);

    coreScale.value = withRepeat(
      withSequence(
        withTiming(palette.maxScale, { duration: palette.pulseMs, easing: ease }),
        withTiming(0.97, { duration: palette.pulseMs, easing: ease })
      ),
      -1,
      false
    );

    haloScale.value = withRepeat(
      withSequence(
        withTiming(palette.maxScale + 0.22, { duration: palette.pulseMs * 1.1, easing: ease }),
        withTiming(1, { duration: palette.pulseMs * 0.9, easing: ease })
      ),
      -1,
      false
    );

    haloOpacity.value = withRepeat(
      withSequence(
        withTiming(isDark ? 0.68 : 0.45, { duration: palette.pulseMs, easing: ease }),
        withTiming(isDark ? 0.16 : 0.12, { duration: palette.pulseMs, easing: ease })
      ),
      -1,
      false
    );
  }, [orbState, isDark, palette.maxScale, palette.pulseMs, coreScale, haloScale, haloOpacity]);

  const coreAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: coreScale.value }],
  }));

  const haloAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: haloScale.value }],
    opacity: haloOpacity.value,
  }));

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`FlowOS orb, state ${orbState}`}
      style={[styles.touchTarget, { width: size, height: size }]}
    >
      <Animated.View
        style={[
          styles.halo,
          {
            width: haloSize,
            height: haloSize,
            borderRadius: haloSize / 2,
            backgroundColor: palette.glow,
          },
          haloAnimatedStyle,
        ]}
      />

      <Svg width={size} height={size} viewBox="0 0 250 250" style={styles.ringSvg}>
        <Circle
          cx="125"
          cy="125"
          r="112"
          stroke={palette.ring}
          strokeWidth="1.2"
          strokeDasharray="6 10"
          fill="none"
          opacity={0.65}
        />
        <Circle
          cx="125"
          cy="125"
          r="94"
          stroke={palette.ring}
          strokeWidth="1.2"
          fill="none"
          opacity={0.35}
        />
      </Svg>

      <Animated.View
        style={[
          styles.orbWrapper,
          { width: coreSize, height: coreSize, borderRadius: coreSize / 2 },
          coreAnimatedStyle,
        ]}
      >
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0.2, y: 0.1 }}
          end={{ x: 0.85, y: 0.95 }}
          style={[styles.orbCore, { borderRadius: coreSize / 2 }]}
        >
          <View
            style={[
              styles.innerHighlight,
              {
                width: Math.round(coreSize * 0.36),
                height: Math.round(coreSize * 0.19),
                top: Math.round(coreSize * 0.14),
                left: Math.round(coreSize * 0.21),
              },
            ]}
          />
          <View
            style={[
              styles.innerCore,
              {
                width: innerSize,
                height: innerSize,
                borderRadius: innerSize / 2,
              },
            ]}
          />
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touchTarget: {
    alignItems: "center",
    justifyContent: "center",
  },
  halo: {
    position: "absolute",
  },
  ringSvg: {
    position: "absolute",
  },
  orbWrapper: {
    shadowColor: "#38bdf8",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 16,
  },
  orbCore: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.26)",
  },
  innerHighlight: {
    position: "absolute",
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    transform: [{ rotate: "-26deg" }],
  },
  innerCore: {
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.3)",
  },
});
