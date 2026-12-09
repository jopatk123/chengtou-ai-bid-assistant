import { Monitor, Moon, Sun } from "lucide-react";
import { Logo } from "../components/Logo";
import { Menu, MenuItem, MenuLabel } from "../components/Menu";
import { cn } from "../lib/cn";
import {
  useAppearance,
  useResolvedTheme,
  type ThemePreference,
} from "../stores/appearance";
import { useNavigation } from "../stores/navigation";
import { NAV_ITEMS } from "./nav";

const isMac = navigator.userAgent.includes("Mac OS X");

const THEME_OPTIONS: {
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}[] = [
  { value: "system", label: "跟随系统", icon: Monitor },
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
];

export function TitleBar() {
  const route = useNavigation((state) => state.route);
  const navigate = useNavigation((state) => state.navigate);
  return (
    <header
      className={cn(
        "app-drag flex h-11 shrink-0 items-center gap-5 border-b border-line bg-surface pr-3",
        isMac ? "pl-[84px]" : "pl-4",
      )}
    >
      <div className="flex items-center gap-2">
        <Logo variant="mark" className="size-6" />
        <span className="text-md font-semibold tracking-wide text-fg">
          城投 AI 投标助理
        </span>
      </div>
      <div className="h-4 w-px bg-line" />
      <nav
        aria-label="主导航"
        className="app-no-drag flex h-full items-stretch gap-1"
      >
        {NAV_ITEMS.map((item) => {
          const active = item.matches.includes(route.name);
          return (
            <button
              key={item.label}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => navigate(item.route)}
              className={cn(
                "relative flex items-center gap-1.5 px-2.5 text-base transition-colors",
                active
                  ? "font-semibold text-accent-text"
                  : "text-fg-muted hover:text-fg",
                "after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full",
                active && "after:bg-accent",
              )}
            >
              <item.icon className="size-4" strokeWidth={1.75} />
              {item.label}
            </button>
          );
        })}
      </nav>
      <div className="app-no-drag ml-auto flex items-center gap-1">
        <ThemeMenu />
      </div>
    </header>
  );
}

function ThemeMenu() {
  const theme = useAppearance((state) => state.theme);
  const setTheme = useAppearance((state) => state.setTheme);
  const ThemeIcon = useResolvedTheme() === "dark" ? Moon : Sun;
  return (
    <Menu
      trigger={
        <button
          type="button"
          aria-label="外观"
          className="inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-muted hover:text-fg"
        >
          <ThemeIcon className="size-4" strokeWidth={1.75} />
        </button>
      }
    >
      <MenuLabel>外观</MenuLabel>
      {THEME_OPTIONS.map((option) => (
        <MenuItem
          key={option.value}
          icon={option.icon}
          checked={theme === option.value}
          onSelect={() => setTheme(option.value)}
        >
          {option.label}
        </MenuItem>
      ))}
    </Menu>
  );
}
