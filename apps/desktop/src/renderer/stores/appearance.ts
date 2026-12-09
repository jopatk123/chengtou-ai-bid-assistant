import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemePreference = "system" | "light" | "dark";
export type AccentCandidate = "teal-indigo" | "indigo";

type AppearanceState = {
  theme: ThemePreference;
  accent: AccentCandidate;
  setTheme: (theme: ThemePreference) => void;
  setAccent: (accent: AccentCandidate) => void;
};

export const useAppearance = create<AppearanceState>()(
  persist(
    (set) => ({
      theme: "system",
      accent: "teal-indigo",
      setTheme: (theme) => set({ theme }),
      setAccent: (accent) => set({ accent }),
    }),
    { name: "appearance" },
  ),
);

/** 把主题偏好与主色写到根元素，styles.css 据此设置 color-scheme；跟随系统由 CSS 完成。 */
export function useApplyAppearance() {
  const theme = useAppearance((state) => state.theme);
  const accent = useAppearance((state) => state.accent);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = accent;
  }, [theme, accent]);
}

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function subscribeSystemTheme(onChange: () => void) {
  darkQuery.addEventListener("change", onChange);
  return () => darkQuery.removeEventListener("change", onChange);
}

/** 只用于显示当前生效的是浅色还是深色（如标题栏图标），不参与配色。 */
export function useResolvedTheme(): "light" | "dark" {
  const theme = useAppearance((state) => state.theme);
  const systemDark = useSyncExternalStore(
    subscribeSystemTheme,
    () => darkQuery.matches,
  );
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}
