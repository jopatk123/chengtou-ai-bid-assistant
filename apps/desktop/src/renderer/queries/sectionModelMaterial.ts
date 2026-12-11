export function sectionModelMaterialKey(projectId: string, chapterId: string) {
  return ["sectionDraft", projectId, chapterId, "modelMaterial"] as const;
}
