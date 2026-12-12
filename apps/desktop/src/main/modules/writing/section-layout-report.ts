import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  SectionBodyBlock,
  SectionLayoutReport,
} from "@chengtou/contracts";
import { readSectionDraftFromDatabase } from "../../section-draft";
import { inspectSectionLayout } from "./section-layout-checks";
import { readLatestSectionPlanFromDatabase } from "./section-plan";

/**
 * 单节版式报告（M1-05-12）：基于已采用正文与当前计划配额给出提示。
 * 报告只读、不阻断保存或导出；候选与未采用内容不检查。
 */
export function readSectionLayoutReport(
  folder: string,
  chapterId: string,
): SectionLayoutReport {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const draft = readSectionDraftFromDatabase(db, chapterId);
    const adopted = draft.adopted;
    if (!adopted) return { status: "no_body" };
    // 人工改过的正文带 HTML 时按块检查；只有段落文本时退回逐段检查。
    const blocks: SectionBodyBlock[] =
      adopted.body.blocks ??
      adopted.body.paragraphs.map((text) => ({
        kind: "paragraph" as const,
        text,
      }));
    const plan = readLatestSectionPlanFromDatabase(db, chapterId)?.plan ?? null;
    return {
      status: "ready",
      chapterId,
      chapterTitle: adopted.candidate.chapterTitle,
      needsReview: draft.adoptedNeedsReview,
      blocks: blocks.length,
      issues: inspectSectionLayout(
        blocks,
        plan && {
          wantsImage: plan.wantsImage,
          figureQuota: plan.figureQuota,
        },
      ),
    };
  } finally {
    db.close();
  }
}
