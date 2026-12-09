import { contextBridge, ipcRenderer } from "electron";
import type { ProjectBridge } from "@chengtou/contracts";

const projects: ProjectBridge = {
  list: () => ipcRenderer.invoke("project.list"),
  open: (id) => ipcRenderer.invoke("project.open", id),
  create: (name) => ipcRenderer.invoke("project.create", name),
};
contextBridge.exposeInMainWorld("projects", projects);
