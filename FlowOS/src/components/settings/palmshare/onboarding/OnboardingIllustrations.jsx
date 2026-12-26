import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Check, FileText, Hand, ShieldCheck, Smartphone, WifiOff } from "lucide-react-native";

const CONFETTI_DOTS = [
  { angle: 0, color: "#38bdf8", dist: 62 },
  { angle: 45, color: "#10b981", dist: 56 },
  { angle: 90, color: "#a78bfa", dist: 64 },
  { angle: 135, color: "#f59e0b", dist: 58 },
  { angle: 180, color: "#38bdf8", dist: 62 },
  { angle: 225, color: "#10b981", dist: 56 },
  { angle: 270, color: "#f43f5e", dist: 60 },
  { angle: 315, color: "#fbbf24", dist: 58 },
];

export default function OnboardingIllustrations({ stepKey, permsGranted, theme }) {
  const anim = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    anim.setValue(0);
    pulse.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    const pulseLoop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: true })
    );
    loop.start();
    pulseLoop.start();
    return () => {
      loop.stop();
      pulseLoop.stop();
    };
  }, [stepKey, anim, pulse]);

  if (stepKey === "intro") {
    const fileX = anim.interpolate({ inputRange: [0, 1], outputRange: [-54, 54] });
    const fileY = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -18, 0] });
    return (
      <View style={styles.stage}>
        <View style={styles.phonesRow}>
          <View style={[styles.phone, { borderColor: "#38bdf8", backgroundColor: theme.surfaceSoft }]}>
            <Smartphone size={26} color="#38bdf8" />
          </View>
          <View style={[styles.phone, { borderColor: "#10b981", backgroundColor: theme.surfaceSoft }]}>
            <Smartphone size={26} color="#10b981" />
          </View>
        </View>
        <Animated.View style={[styles.flyingFile, { transform: [{ translateX: fileX }, { translateY: fileY }] }]}>
          <FileText size={16} color="#041018" />
        </Animated.View>
        <View style={styles.centerBadge}>
          <WifiOff size={12} color="#38bdf8" />
          <Text style={styles.badgeLabel}>Zero Internet · ✋ P2P</Text>
        </View>
      </View>
    );
  }

  if (stepKey === "permissions") {
    const chips = ["Bluetooth", "Nearby", "Location", "Notify"];
    const chipScale = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.96, 1.04, 0.96] });
    return (
      <View style={styles.stage}>
        <View style={styles.chipGrid}>
          {chips.map((label) => {
            const bg = permsGranted ? "rgba(16,185,129,0.2)" : "rgba(245,158,11,0.18)";
            const fg = permsGranted ? "#10b981" : "#f59e0b";
            return (
              <Animated.View
                key={label}
                style={[styles.permChip, { backgroundColor: bg, borderColor: fg, transform: [{ scale: chipScale }] }]}
              >
                {permsGranted ? <Check size={12} color={fg} strokeWidth={3} /> : <ShieldCheck size={12} color={fg} />}
                <Text style={[styles.permText, { color: fg }]}>{label}</Text>
              </Animated.View>
            );
          })}
        </View>
      </View>
    );
  }

  if (stepKey === "mode") {
    const knobX = anim.interpolate({ inputRange: [0, 1], outputRange: [4, 42] });
    const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.35] });
    const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });
    return (
      <View style={styles.stage}>
        <Animated.View style={[styles.glowRing, { transform: [{ scale: glowScale }], opacity: glowOpacity }]} />
        <View style={styles.toggleTrack}>
          <Animated.View style={[styles.toggleKnob, { transform: [{ translateX: knobX }] }]} />
        </View>
        <Text style={[styles.subCaption, { color: "#38bdf8" }]}>Visible as "FlowOS Device"</Text>
      </View>
    );
  }

  if (stepKey === "gesture") {
    const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.5] });
    const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] });
    const handScale = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.14, 1] });
    return (
      <View style={styles.stage}>
        <Animated.View style={[styles.cameraRing, { transform: [{ scale: ringScale }], opacity: ringOpacity }]} />
        <View style={styles.lensCircle}>
          <Animated.Text style={[styles.bigEmoji, { transform: [{ scale: handScale }] }]}>✋</Animated.Text>
        </View>
        <Text style={[styles.subCaption, { color: theme.textMuted }]}>Front camera · MediaPipe ~5.5 fps</Text>
      </View>
    );
  }

  if (stepKey === "connect") {
    const ripple = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.7] });
    const ripOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] });
    return (
      <View style={styles.stage}>
        <Animated.View style={[styles.radarRing, { transform: [{ scale: ripple }], opacity: ripOpacity }]} />
        <View style={styles.phonesRow}>
          <View style={[styles.phone, { borderColor: "#10b981", backgroundColor: theme.surfaceSoft }]}>
            <Text style={styles.phoneTag}>A</Text>
          </View>
          <View style={styles.authPill}>
            <Text style={styles.authText}>4829</Text>
          </View>
          <View style={[styles.phone, { borderColor: "#38bdf8", backgroundColor: theme.surfaceSoft }]}>
            <Text style={styles.phoneTag}>B</Text>
          </View>
        </View>
        <Text style={[styles.subCaption, { color: "#10b981" }]}>Match code → Tap Accept</Text>
      </View>
    );
  }

  if (stepKey === "hand_flow") {
    const fistOp = anim.interpolate({ inputRange: [0, 0.28, 0.42, 0.72, 1], outputRange: [0.25, 0.25, 1, 1, 0.25] });
    const openOp = anim.interpolate({ inputRange: [0, 0.28, 0.42, 0.72, 1], outputRange: [1, 1, 0.25, 0.25, 1] });
    return (
      <View style={styles.stage}>
        <View style={styles.handSeq}>
          <Animated.View style={[styles.handBox, { opacity: openOp }]}>
            <Text style={styles.seqEmoji}>✋</Text>
            <Text style={styles.seqLabel}>Ready</Text>
          </Animated.View>
          <Text style={styles.arrow}>→</Text>
          <Animated.View style={[styles.handBox, { opacity: fistOp, borderColor: "#f59e0b" }]}>
            <Text style={styles.seqEmoji}>✊</Text>
            <Text style={styles.seqLabel}>Grab 250ms</Text>
          </Animated.View>
          <Text style={styles.arrow}>→</Text>
          <Animated.View style={[styles.handBox, { opacity: openOp, borderColor: "#10b981" }]}>
            <Text style={styles.seqEmoji}>👐</Text>
            <Text style={styles.seqLabel}>Send</Text>
          </Animated.View>
        </View>
      </View>
    );
  }

  if (stepKey === "track_cancel") {
    const barScale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.92] });
    return (
      <View style={styles.stage}>
        <View style={styles.fakePill}>
          <Text style={styles.fakePillText}>PalmShare · 42% · 18.4 MB/s</Text>
        </View>
        <View style={[styles.track, { backgroundColor: theme.border }]}>
          <Animated.View style={[styles.fill, { transform: [{ scaleX: barScale }] }]} />
        </View>
        <View style={styles.cancelHint}>
          <Hand size={12} color="#ef4444" />
          <Text style={[styles.cancelHintText, { color: "#f87171" }]}>Fist or Stop button → Cancel</Text>
        </View>
      </View>
    );
  }

  // "ready" celebration
  const checkScale = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.92, 1.08, 0.92] });
  const burst = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] });
  const dotOp = pulse.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.85, 0] });
  return (
    <View style={styles.stage}>
      {CONFETTI_DOTS.map((d) => {
        const rad = (d.angle * Math.PI) / 180;
        const tx = burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(rad) * d.dist] });
        const ty = burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(rad) * d.dist] });
        return (
          <Animated.View
            key={d.angle}
            style={[
              styles.confetti,
              { backgroundColor: d.color, opacity: dotOp, transform: [{ translateX: tx }, { translateY: ty }] },
            ]}
          />
        );
      })}
      <Animated.View style={[styles.readyCircle, { transform: [{ scale: checkScale }] }]}>
        <Check size={40} color="#041018" strokeWidth={3.2} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { height: 170, width: "100%", alignItems: "center", justifyContent: "center", gap: 12 },
  phonesRow: { flexDirection: "row", alignItems: "center", gap: 26 },
  phone: { width: 58, height: 90, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  phoneTag: { fontSize: 18, fontWeight: "800", color: "#e2e8f0" },
  flyingFile: {
    position: "absolute",
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: "#38bdf8",
    alignItems: "center",
    justifyContent: "center",
  },
  centerBadge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: "rgba(56,189,248,0.14)" },
  badgeLabel: { fontSize: 11.5, fontWeight: "700", color: "#38bdf8" },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10, maxWidth: 240 },
  permChip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  permText: { fontSize: 12, fontWeight: "700" },
  toggleTrack: { width: 84, height: 46, borderRadius: 23, backgroundColor: "#10b981", justifyContent: "center" },
  toggleKnob: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#ffffff" },
  glowRing: { position: "absolute", width: 96, height: 58, borderRadius: 29, borderWidth: 3, borderColor: "#10b981" },
  cameraRing: { position: "absolute", width: 92, height: 92, borderRadius: 46, borderWidth: 2.5, borderColor: "#38bdf8" },
  lensCircle: { width: 82, height: 82, borderRadius: 41, backgroundColor: "rgba(56,189,248,0.16)", borderWidth: 2, borderColor: "#38bdf8", alignItems: "center", justifyContent: "center" },
  bigEmoji: { fontSize: 38 },
  radarRing: { position: "absolute", width: 100, height: 100, borderRadius: 50, borderWidth: 2, borderColor: "#38bdf8" },
  authPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9, backgroundColor: "rgba(56,189,248,0.2)", borderWidth: 1, borderColor: "#38bdf8" },
  authText: { fontSize: 14, fontWeight: "800", letterSpacing: 2, color: "#38bdf8" },
  handSeq: { flexDirection: "row", alignItems: "center", gap: 8 },
  handBox: { width: 78, borderRadius: 14, borderWidth: 1.5, borderColor: "#38bdf8", backgroundColor: "rgba(15,23,42,0.7)", paddingVertical: 10, alignItems: "center", gap: 4 },
  seqEmoji: { fontSize: 28 },
  seqLabel: { fontSize: 10.5, fontWeight: "700", color: "#e2e8f0" },
  arrow: { fontSize: 16, fontWeight: "800", color: "#64748b" },
  fakePill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: "rgba(15,23,42,0.92)", borderWidth: 1, borderColor: "#38bdf8" },
  fakePillText: { fontSize: 12.5, fontWeight: "700", color: "#38bdf8" },
  track: { width: 220, height: 9, borderRadius: 999, overflow: "hidden" },
  fill: { width: "100%", height: "100%", backgroundColor: "#38bdf8", borderRadius: 999 },
  cancelHint: { flexDirection: "row", alignItems: "center", gap: 5 },
  cancelHintText: { fontSize: 11.5, fontWeight: "700" },
  readyCircle: { width: 84, height: 84, borderRadius: 42, backgroundColor: "#10b981", alignItems: "center", justifyContent: "center" },
  confetti: { position: "absolute", width: 10, height: 10, borderRadius: 5 },
  subCaption: { fontSize: 12, fontWeight: "600" },
});
