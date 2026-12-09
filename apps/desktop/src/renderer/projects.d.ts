import type { ProjectBridge } from "@chengtou/contracts";
declare global {
  interface Window {
    projects: ProjectBridge;
  }
}
