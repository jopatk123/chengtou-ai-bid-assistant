import { create } from "zustand";
import type { SourceTarget } from "../queries/viewModels";

export type ReferenceTab = "source" | "scores" | "facts" | "knowledge";
export type BottomTab = "tasks" | "todos" | "aiCalls";

type WorkbenchUiState = {
  selectedNodeId?: string;
  referenceTab: ReferenceTab;
  revealed?: SourceTarget;
  bottomTab: BottomTab;
  selectNode: (id: string) => void;
  setReferenceTab: (tab: ReferenceTab) => void;
  revealSource: (target: SourceTarget) => void;
  setBottomTab: (tab: BottomTab) => void;
};

export const useWorkbenchUi = create<WorkbenchUiState>()((set) => ({
  referenceTab: "source",
  bottomTab: "tasks",
  selectNode: (selectedNodeId) => set({ selectedNodeId }),
  setReferenceTab: (referenceTab) => set({ referenceTab }),
  revealSource: (target) =>
    set({ revealed: { ...target }, referenceTab: "source" }),
  setBottomTab: (bottomTab) => set({ bottomTab }),
}));
