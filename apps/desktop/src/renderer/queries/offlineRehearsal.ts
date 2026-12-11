export function offlineRehearsalKey(projectId: string, chapterId: string) {
  return ["sectionDraft", projectId, chapterId, "offlineRehearsal"] as const;
}
