import { type LucideIcon, Monitor, Moon, Sun } from "lucide-react";
import type { ThemePreference } from "../../stores/appearance";

export const THEME_OPTIONS: {
  value: ThemePreference;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: "system", label: "跟随系统", icon: Monitor },
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
];
