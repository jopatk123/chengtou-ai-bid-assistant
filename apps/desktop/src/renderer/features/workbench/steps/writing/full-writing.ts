import type { ProjectBridge, SectionBatchCandidate } from "@chengtou/contracts";

export function unwritten(items: SectionBatchCandidate[]) {
  return items.filter(
    (item) => !item.hasBody && !item.running && !item.hasCandidate,
  );
}

export function adoptable(items: SectionBatchCandidate[]) {
  return items.filter(
    (item) =>
      item.status === "ready" &&
      !item.running &&
      !item.hasBody &&
      !!item.currentCandidateId &&
      !item.reviewReasons.length,
  );
}

// 在用户点击生成时才补齐计划。读写之间发生变化时交给版本检查，继续处理其余章节。
export async function prepareFullWriting(
  api: Pick<
    ProjectBridge,
    "readSectionBatchPreview" | "readSectionPlan" | "saveSectionPlan"
  >,
  projectId: string,
  only?: string,
  signal?: AbortSignal,
) {
  const filter = (items: SectionBatchCandidate[]) =>
    unwritten(items).filter((item) => !only || only === item.chapterId);
  const before = filter(await api.readSectionBatchPreview(projectId));
  const failed: string[] = [];
  for (const item of before) {
    if (signal?.aborted) break;
    if (item.reason !== "plan_required") continue;
    try {
      const { review, saved } = await api.readSectionPlan(
        projectId,
        item.chapterId,
      );
      if (!signal?.aborted && !saved && review.status === "ready")
        await api.saveSectionPlan(projectId, item.chapterId, {
          expectedPlanId: null,
          basisKey: review.basisKey,
          plan: review.suggestion,
        });
    } catch {
      failed.push(item.title);
    }
  }
  const all = await api.readSectionBatchPreview(projectId);
  const ready = filter(all).filter(
    (item) => item.status === "ready" && item.reviewKey,
  );
  return { all, ready, failed };
}

export async function adoptEmptySections(
  api: Pick<ProjectBridge, "adoptSectionModel">,
  projectId: string,
  items: SectionBatchCandidate[],
  signal?: AbortSignal,
) {
  const failed: string[] = [];
  let adopted = 0;
  for (const item of adoptable(items)) {
    if (signal?.aborted) break;
    try {
      await api.adoptSectionModel(projectId, item.chapterId, {
        candidateId: item.currentCandidateId!,
        expectedBodyId: null,
      });
      adopted++;
    } catch {
      failed.push(item.title);
    }
  }
  return { failed, adopted };
}
