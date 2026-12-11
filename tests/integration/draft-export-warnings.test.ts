import { expect, test } from "vitest";
import {
  freezeDraftExport,
  previewDraftExport,
} from "../../apps/desktop/src/main/draft-export";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/section-draft";
import { prepareWritingProject } from "./support/writing-project";

test("导出预检按小节列出配图占位，且不改变可锁定的预检版本", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const review = readSectionDraft(project.folder, a).review;
    if (review.status !== "ready") throw new Error("样本小节应可起草");
    const adopted = adoptSectionCandidate(
      project.folder,
      a,
      generateSectionCandidate(project.folder, a, review.basisKey).id,
      null,
    );

    const clean = previewDraftExport(project.folder);
    if (clean.status !== "ready") throw new Error("采用后应可导出");
    expect(clean.warnings).toEqual([]);

    const edited = saveSectionBodyEdit(project.folder, a, {
      expectedBodyId: adopted.body.id,
      paragraphs: [
        "【配图占位：巡检路线图】",
        "【配图占位】",
        "按月检查执行记录。",
      ],
    });

    const warned = previewDraftExport(project.folder);
    if (warned.status !== "ready") throw new Error("修订后应可导出");
    expect(warned.warnings).toEqual([
      {
        chapterId: a,
        title: edited.candidate.chapterTitle,
        figurePlaceholders: 2,
      },
    ]);
    expect(warned.reviewKey).not.toBe(clean.reviewKey);
    expect(
      freezeDraftExport(project.folder, warned.reviewKey).snapshot,
    ).toEqual(warned.snapshot);
  } finally {
    project.cleanup();
  }
});
