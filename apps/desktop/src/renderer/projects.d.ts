import type {
  LibraryBridge,
  ProjectBridge,
  SettingsBridge,
} from "@chengtou/contracts";
declare global {
  interface Window {
    projects: ProjectBridge;
    settings: SettingsBridge;
    library: LibraryBridge;
  }
}
