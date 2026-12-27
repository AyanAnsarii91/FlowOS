import { Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brain, Orbit, SlidersHorizontal, Sparkles } from "lucide-react-native";

import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";

const TABS = [
  { key: "flow", label: "Flow", icon: Orbit },
  { key: "avatar", label: "Avatar", icon: Sparkles },
  { key: "memory", label: "Memory", icon: Brain },
  { key: "control", label: "Control", icon: SlidersHorizontal },
];

export default function FloatingTabBar({ activeTab, onSelectTab, showAvatar = true }) {
  const { theme } = useAppTheme();
  const { isCompact } = useResponsive();
  const insets = useSafeAreaInsets();
  const visibleTabs = showAvatar ? TABS : TABS.filter((t) => t.key !== "avatar");

  const handlePress = (key) => {
    if (key === activeTab) return;
    Haptics.selectionAsync();
    onSelectTab(key);
  };

  const bottomOffset = Math.max(insets.bottom, 12);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.outerContainer, { bottom: bottomOffset }]}
    >
      <View
        style={[
          styles.barWrapper,
          {
            borderColor: theme.borderStrong,
            backgroundColor: theme.tabBarBg,
            maxWidth: isCompact ? 344 : 410,
          },
        ]}
      >
        <BlurView intensity={45} tint={theme.blurTint} style={styles.blurRow}>
          {visibleTabs.map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            const color = isActive ? theme.accent : theme.textMuted;

            return (
              <Pressable
                key={key}
                onPress={() => handlePress(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                style={({ pressed }) => [
                  styles.tabButton,
                  isActive && { backgroundColor: theme.tabActiveBg },
                  pressed && styles.pressed,
                ]}
              >
                <Icon size={17} color={color} strokeWidth={isActive ? 2.4 : 2} />
                <Text
                  style={[
                    styles.tabLabel,
                    { color, fontWeight: isActive ? "700" : "500" },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
                {isActive ? (
                  <View
                    style={[styles.activeDot, { backgroundColor: theme.accent }]}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </BlurView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 18,
  },
  barWrapper: {
    width: "100%",
    borderRadius: 999,
    overflow: "hidden",
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 22,
    elevation: 14,
  },
  blurRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 6,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
  tabLabel: {
    fontSize: 12,
    letterSpacing: 0.2,
  },
  activeDot: {
    position: "absolute",
    bottom: 4,
    width: 14,
    height: 2.5,
    borderRadius: 2,
  },
});
