import { Pressable, StyleSheet, Text, View } from "react-native";
import { Camera, MonitorUp } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";

/**
 * Compact standby chips for launching Screen Share or Camera live mode.
 * Stream state/listeners live in useLiveStreamSync so standby UI can unmount cleanly.
 */
export default function LiveStreamControls({
  screenActive = false,
  camActive = false,
  facing = "back",
  onToggleScreen,
  onToggleCamera,
}) {
  const { theme } = useAppTheme();

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onToggleScreen}
        hitSlop={6}
        style={({ pressed }) => [
          styles.chip,
          {
            backgroundColor: screenActive ? theme.accent : theme.surface,
            borderColor: screenActive ? theme.accent : theme.borderStrong,
          },
          pressed && styles.pressed,
        ]}
      >
        <MonitorUp size={13} color={screenActive ? theme.accentText : theme.textSecondary} />
        <Text style={[styles.label, { color: screenActive ? theme.accentText : theme.textSecondary }]}>
          {screenActive ? "Sharing" : "Screen Share"}
        </Text>
      </Pressable>

      <Pressable
        onPress={onToggleCamera}
        hitSlop={6}
        style={({ pressed }) => [
          styles.chip,
          {
            backgroundColor: camActive ? theme.accent : theme.surface,
            borderColor: camActive ? theme.accent : theme.borderStrong,
          },
          pressed && styles.pressed,
        ]}
      >
        <Camera size={13} color={camActive ? theme.accentText : theme.textSecondary} />
        <Text style={[styles.label, { color: camActive ? theme.accentText : theme.textSecondary }]}>
          {camActive ? `Cam · ${facing}` : "Camera"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  label: { fontSize: 12, fontWeight: "700" },
  pressed: { opacity: 0.82, transform: [{ scale: 0.97 }] },
});
