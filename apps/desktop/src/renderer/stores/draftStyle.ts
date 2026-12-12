import { create } from "zustand";

/** 同一会话中，单节预览跟随本项目导出页的模板选择。 */
const useProjectStyles = create<Record<string, string>>(() => ({}));

export function useDraftStyleId(projectId: string) {
  return useProjectStyles(
    (styles) => styles[projectId] ?? "builtin-technical-standard",
  );
}

export function selectDraftStyle(projectId: string, styleId: string) {
  useProjectStyles.setState({ [projectId]: styleId });
}
