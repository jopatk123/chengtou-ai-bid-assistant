import type { ProjectBridge, SettingsBridge } from "@chengtou/contracts";
declare global {
  interface Window {
    projects: ProjectBridge;
    settings: SettingsBridge;
  }
}
