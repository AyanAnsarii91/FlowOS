import { useEffect } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import {
  AlertTriangle,
  Fingerprint,
  Headphones,
  Play,
  Square,
  Timer,
} from "lucide-react-native";

import { useSessionStore } from "../../store/useSessionStore";
import OrbVisualizer from "../../components/orb/OrbVisualizer";
import StatusPill from "../../components/common/StatusPill";
import EventCard from "../../components/timeline/EventCard";

const formatTimer = (totalSeconds) => {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

const STATE_LABEL = {
  idle: "STANDBY",
  listening: "LISTENING",
  speaking: "SPEAKING",
  alert: "CONFLICT ALERT",
};

const STATE_COLOR = {
  idle: "#64748b",
  listening: "#38bdf8",
  speaking: "#a78bfa",
  alert: "#f87171",
};

export default function HomeOrbScreen() {
  const isActive = useSessionStore((s) => s.isActive);
  const timeRemaining = useSessionStore((s) => s.timeRemaining);
  const orbState = useSessionStore((s) => s.orbState);
  const audioInputSource = useSessionStore((s) => s.audioInputSource || "phone");
  const timelineEvents = useSessionStore((s) => s.timelineEvents);

  const startSession = useSessionStore((s) => s.startSession);
  const endSession = useSessionStore((s) => s.endSession);
  const tickTimer = useSessionStore((s) => s.tickTimer);
  const setOrbState = useSessionStore((s) => s.setOrbState);
  const toggleEarbuds = useSessionStore((s) => s.toggleEarbuds);
  const simulateAlert = useSessionStore((s) => s.simulateAlert);

  useEffect(() => {
    if (!isActive) return undefined;
    const interval = setInterval(tickTimer, 1000);
    return () => clearInterval(interval);
  }, [isActive, tickTimer]);

  const handleSessionToggle = () => {
    if (isActive) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      endSession();
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      startSession();
    }
  };

  const handleSimulateAlert = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    simulateAlert();
  };

  const handleOrbPress = () => {
    Haptics.selectionAsync();
    if (orbState === "alert") {
      setOrbState(isActive ? "listening" : "idle");
      return;
    }
    if (isActive) {
      setOrbState(orbState === "listening" ? "speaking" : "listening");
    }
  };

  const handleEarbudsToggle = () => {
    Haptics.selectionAsync();
    toggleEarbuds();
  };

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={["#091024", "#050811", "#03050c"]}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={styles.safeArea}>
        {/* Top glass status pills */}
        <View style={styles.pillRow}>
          <StatusPill
            icon={Headphones}
            label={audioInputSource === "buds" ? "Buds" : audioInputSource === "wired" ? "Wired" : "Phone"}
            tone={audioInputSource !== "phone" ? "active" : "muted"}
            onPress={handleEarbudsToggle}
          />
          <StatusPill icon={Fingerprint} label="Owner" tone="cyan" />
          <StatusPill
            icon={Timer}
            label={formatTimer(timeRemaining)}
            tone={isActive ? "active" : "muted"}
          />
        </View>

        {/* Center Orb zone */}
        <View style={styles.orbSection}>
          <Text style={styles.brand}>FLOWOS</Text>
          <Text style={[styles.stateText, { color: STATE_COLOR[orbState] }]}>
            {STATE_LABEL[orbState]}
          </Text>

          <View style={styles.orbFrame}>
            <OrbVisualizer orbState={orbState} onPress={handleOrbPress} />
          </View>

          <View style={styles.controls}>
            <Pressable
              onPress={handleSessionToggle}
              style={({ pressed }) => [
                styles.primaryButton,
                isActive ? styles.endButton : styles.startButton,
                pressed && styles.buttonPressed,
              ]}
              accessibilityRole="button"
            >
              {isActive ? (
                <Square size={16} color="#fecaca" fill="#fecaca" />
              ) : (
                <Play size={16} color="#041018" fill="#041018" />
              )}
              <Text style={[styles.primaryButtonText, isActive && styles.endButtonText]}>
                {isActive ? "End Session" : "Start 30m Session"}
              </Text>
            </Pressable>

            <Pressable
              onPress={handleSimulateAlert}
              style={({ pressed }) => [
                styles.alertButton,
                pressed && styles.buttonPressed,
              ]}
              accessibilityRole="button"
            >
              <AlertTriangle size={14} color="#fbbf24" />
              <Text style={styles.alertButtonText}>Simulate Alert</Text>
            </Pressable>
          </View>
        </View>

        {/* Bottom compact activity timeline */}
        <View style={styles.timelineSection}>
          <Text style={styles.timelineHeader}>RECENT ACTIVITY</Text>
          <FlatList
            data={timelineEvents.slice(0, 4)}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <EventCard event={item} />}
            ItemSeparatorComponent={() => <View style={styles.cardGap} />}
            scrollEnabled={false}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#050811" },
  safeArea: { flex: 1, paddingHorizontal: 18, justifyContent: "space-between" },
  pillRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 8,
  },
  orbSection: { alignItems: "center", justifyContent: "center", flex: 1 },
  brand: {
    color: "#f8fafc",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 4,
    marginBottom: 6,
  },
  stateText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 2.2,
    marginBottom: 14,
  },
  orbFrame: { marginBottom: 24 },
  controls: { width: "100%", alignItems: "center", gap: 12 },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    width: "82%",
    paddingVertical: 15,
    borderRadius: 999,
  },
  startButton: { backgroundColor: "#38bdf8" },
  endButton: {
    backgroundColor: "rgba(127, 29, 29, 0.55)",
    borderWidth: 1,
    borderColor: "rgba(248, 113, 113, 0.45)",
  },
  primaryButtonText: { color: "#041018", fontSize: 15, fontWeight: "700" },
  endButtonText: { color: "#fecaca" },
  alertButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(251, 191, 36, 0.3)",
  },
  alertButtonText: { color: "#fbbf24", fontSize: 12, fontWeight: "600" },
  buttonPressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  timelineSection: { paddingBottom: 12 },
  timelineHeader: {
    color: "#64748b",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.8,
    marginBottom: 10,
    marginLeft: 4,
  },
  cardGap: { height: 8 },
});
