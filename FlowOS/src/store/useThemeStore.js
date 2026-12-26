import { create } from "zustand";
import { DARK_THEME, LIGHT_THEME } from "../config/theme";

export const useThemeStore = create((set) => ({
  mode: "light",
  toggleTheme: () =>
    set((state) => ({ mode: state.mode === "dark" ? "light" : "dark" })),
  setThemeMode: (mode) => set({ mode: mode === "light" ? "light" : "dark" }),
}));

export const useAppTheme = () => {
  const mode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const setThemeMode = useThemeStore((s) => s.setThemeMode);

  return {
    theme: mode === "light" ? LIGHT_THEME : DARK_THEME,
    mode,
    isDark: mode === "dark",
    toggleTheme,
    setThemeMode,
  };
};
