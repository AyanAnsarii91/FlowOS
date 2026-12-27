import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";

import { useAppTheme } from "./src/store/useThemeStore";
import AppNavigator from "./src/navigation/AppNavigator";
import ServerWakeUpModal from "./src/components/ServerWakeUpModal";
import { warmUpBackend } from "./src/config/apiConfig";
import { hydrateLocalConfig } from "./src/services/offline/core/offlineModeStore";

function RootContent() {
  const { theme } = useAppTheme();

  useEffect(() => {
    hydrateLocalConfig().finally(() => {
      warmUpBackend();
    });
  }, []);

  return (
    <>
      <StatusBar style={theme.statusBarStyle} />
      <AppNavigator />
      <ServerWakeUpModal />
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <RootContent />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
