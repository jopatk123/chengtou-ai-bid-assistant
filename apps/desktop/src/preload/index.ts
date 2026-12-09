import { contextBridge, ipcRenderer } from "electron";
import type { ProjectBridge } from "@chengtou/contracts";

const projects: ProjectBridge = {
  sources: (id) => ipcRenderer.invoke("source.list", id),
  importDocx: (id) => ipcRenderer.invoke("source.importDocx", id),
  list: () => ipcRenderer.invoke("project.list"),
  open: (id) => ipcRenderer.invoke("project.open", id),
  create: (name) => ipcRenderer.invoke("project.create", name),
};
contextBridge.exposeInMainWorld("projects", projects);
