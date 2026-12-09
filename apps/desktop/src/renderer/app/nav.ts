import {
  BookMarked,
  FolderKanban,
  ListChecks,
  type LucideIcon,
  Palette,
  Settings,
} from "lucide-react";
import { isDemoMode } from "../queries/dataSource";
import type { Route } from "./routes";

export const galleryEnabled = import.meta.env.DEV || isDemoMode;

type NavItem = {
  label: string;
  icon: LucideIcon;
  route: Route;
  matches: Route["name"][];
};

export const NAV_ITEMS: NavItem[] = [
  {
    label: "投标项目",
    icon: FolderKanban,
    route: { name: "projects" },
    matches: ["projects", "workbench"],
  },
  {
    label: "资料库",
    icon: BookMarked,
    route: { name: "library" },
    matches: ["library"],
  },
  {
    label: "任务中心",
    icon: ListChecks,
    route: { name: "tasks" },
    matches: ["tasks"],
  },
  {
    label: "设置",
    icon: Settings,
    route: { name: "settings" },
    matches: ["settings"],
  },
  ...(galleryEnabled
    ? [
        {
          label: "设计规范",
          icon: Palette,
          route: { name: "gallery" } as Route,
          matches: ["gallery" as const],
        },
      ]
    : []),
];
