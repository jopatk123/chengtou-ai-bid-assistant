import { create } from "zustand";

import { persist } from "zustand/middleware";
/** 单节预览和导出共用本机项目偏好，未选择过样式的项目沿用默认值。 */
const useProjectStyles = create<Record<string, string>>()(
  persist(() => ({}), { name: "project-draft-styles" }),
);

export function useDraftStyleId(projectId: string) {
  return useProjectStyles(
    (styles) =>
      styles[projectId] ?? styles.default ?? "builtin-technical-standard",
  );
}

export function selectDraftStyle(projectId: string, styleId: string) {
  useProjectStyles.setState({ [projectId]: styleId });
}

export function useDefaultDraftStyle() {
  return useProjectStyles(
    (styles) => styles.default ?? "builtin-technical-standard",
  );
}

export function setDefaultDraftStyle(id: string) {
  useProjectStyles.setState({ default: id });
}
