import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { setAvatarRuntimeState } from "../avatar/bridge/emoteDispatcher";
import IncomingCallAgentBanner from "../components/settings/calling/IncomingCallAgentBanner";
import { configureCallAgentRuntime, syncCallMonitorWithEnabled } from "../services/calling/callAgentRuntime";
import { speakNeuralPlainText } from "../hooks/voice/ambientOutcomeAudio";
import { getFocusStoreSnapshot } from "../services/focus/focusStore";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from "@react-navigation/native";

import { useAppTheme } from "../store/useThemeStore";
import { useAuthStore } from "../store/useAuthStore";
import { useSessionStore } from "../store/useSessionStore";
import FloatingTabBar from "../components/navigation/FloatingTabBar";
import FlowScreen from "../screens/home/FlowScreen";
import AvatarScreen from "../screens/home/AvatarScreen";
import MemoryScreen from "../screens/manage/MemoryScreen";
import ControlScreen from "../screens/manage/ControlScreen";
import OnboardingScreen from "../screens/auth/OnboardingScreen";
import AuthScreen from "../screens/auth/AuthScreen";
import ProfileScreen from "../screens/manage/ProfileScreen";

export default function AppNavigator() {
  const { theme, isDark } = useAppTheme();
  const user = useAuthStore((s) => s.user);
  const isHydrating = useAuthStore((s) => s.isHydrating);
  const hydrateAuth = useAuthStore((s) => s.hydrateAuth);
  const hasCompletedSetup = useSessionStore((s) => s.hasCompletedSetup);
  const avatarEnabled = useSessionStore((s) => Boolean(s.avatarEnabled));
  const avatarPrefs = useSessionStore((s) => s.avatarPrefs);
  const callingPrefs = useSessionStore((s) => s.callingPrefs);
  const setIsDeveloper = useSessionStore((s) => s.setIsDeveloper);

  useEffect(() => {
    const flag = Boolean(user?.isDeveloper);
    setIsDeveloper(flag);
    console.log("[dev] auth_flag isDeveloper=" + flag + " hasUser=" + Boolean(user));
  }, [user, setIsDeveloper]);

  useEffect(() => {
    setAvatarRuntimeState({ enabled: avatarEnabled, prefs: avatarPrefs });
  }, [avatarEnabled, avatarPrefs]);

  useEffect(() => {
    configureCallAgentRuntime({
      getPrefs: () => useSessionStore.getState().callingPrefs,
      getUserName: () => useSessionStore.getState().userName || "Ayan",
      getBusy: () => Boolean(getFocusStoreSnapshot().activeBlock),
      onSpeakPrompt: (txt) => speakNeuralPlainText(txt),
    });
    syncCallMonitorWithEnabled(Boolean(callingPrefs?.enabled)).catch(() => {});
  }, [callingPrefs?.enabled]);

  const [activeTab, setActiveTab] = useState("flow");
  const [showProfile, setShowProfile] = useState(false);

  useEffect(() => {
    if (!avatarEnabled && activeTab === "avatar") setActiveTab("flow");
  }, [avatarEnabled, activeTab]);

  useEffect(() => {
    hydrateAuth();
  }, [hydrateAuth]);

  const navigationTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: theme.bg,
        card: theme.bg,
        text: theme.text,
        border: theme.border,
        primary: theme.accent,
      },
    };
  }, [isDark, theme]);

  if (isHydrating) {
    return (
      <View style={[styles.splash, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.accent} />
        <Text style={[styles.splashText, { color: theme.textMuted }]}>FLOWOS</Text>
      </View>
    );
  }

  if (!user) {
    return (
      <NavigationContainer theme={navigationTheme}>
        <AuthScreen />
      </NavigationContainer>
    );
  }

  if (!hasCompletedSetup) {
    return (
      <NavigationContainer theme={navigationTheme}>
        <OnboardingScreen />
      </NavigationContainer>
    );
  }

  if (showProfile) {
    return (
      <NavigationContainer theme={navigationTheme}>
        <ProfileScreen onBack={() => setShowProfile(false)} />
      </NavigationContainer>
    );
  }

  return (
    <NavigationContainer theme={navigationTheme}>
      <View style={[styles.container, { backgroundColor: theme.bg }]}>
        <View style={[styles.screen, activeTab !== "flow" && styles.hidden]}>
          <FlowScreen />
        </View>

        {avatarEnabled ? (
          <View
            style={[styles.screen, activeTab !== "avatar" && styles.avatarHidden]}
            pointerEvents={activeTab === "avatar" ? "auto" : "none"}
          >
            <AvatarScreen isTabActive={activeTab === "avatar"} />
          </View>
        ) : null}

        <View style={[styles.screen, activeTab !== "memory" && styles.hidden]}>
          <MemoryScreen />
        </View>

        <View style={[styles.screen, activeTab !== "control" && styles.hidden]}>
          <ControlScreen
            onOpenProfile={() => setShowProfile(true)}
            onOpenAvatar={() => setActiveTab("avatar")}
          />
        </View>

        <FloatingTabBar activeTab={activeTab} onSelectTab={setActiveTab} showAvatar={avatarEnabled} />
        <IncomingCallAgentBanner />
      </View>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  screen: { flex: 1 },
  hidden: { display: "none" },
  avatarHidden: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  splash: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14 },
  splashText: { fontSize: 12, fontWeight: "700", letterSpacing: 4 },
});
