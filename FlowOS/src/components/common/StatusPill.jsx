import { Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";

import { useAppTheme } from "../../store/useThemeStore";

export default function StatusPill({
  icon: Icon,
  label,
  tone = "muted",
  onPress,
}) {
  const { theme } = useAppTheme();

  const toneColors = {
    active: theme.success,
    cyan: theme.accent,
    warning: theme.warning,
    alert: theme.danger,
    muted: theme.textMuted,
  };

  const dotColor = toneColors[tone] || theme.textMuted;

  const content = (
    <BlurView intensity={30} tint={theme.blurTint} style={styles.blur}>
      <View style={[styles.dot, { backgroundColor: dotColor }]} />
      {Icon ? (
        <Icon size={13} color={theme.textSecondary} strokeWidth={2} />
      ) : null}
      <Text style={[styles.label, { color: theme.text }]} numberOfLines={1}>
        {label}
      </Text>
    </BlurView>
  );

  const wrapperStyle = [
    styles.wrapper,
    {
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
  ];

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [...wrapperStyle, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        {content}
      </Pressable>
    );
  }

  return <View style={wrapperStyle}>{content}</View>;
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: 999,
    overflow: "hidden",
    borderWidth: 1,
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  blur: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
});
