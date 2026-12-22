import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { readWritingOutline } from "../../apps/desktop/src/main/modules/outline/writing-outline";
import {
  confirmSuboutline,
  readSuboutline,
} from "../../apps/desktop/src/main/modules/outline/suboutline";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  prepareWritingProject,
  runModelBody,
  saveFigurePlan,
} from "./support/writing-project";

/** 给新出现的写作小节起草并保存计划；材料要以已保存计划为前提。 */
function savePlan(folder: string, chapterId: string) {
  const state = readSectionWritingPlan(folder, chapterId);
  if (state.review.status !== "ready") throw new Error("小节计划应可起草");
  return saveSectionWritingPlan(folder, chapterId, {
    basisKey: state.review.basisKey,
    expectedPlanId: null,
    plan: state.review.suggestion,
  });
}

/** 在指定一级目录下建二三级目录，返回两个写作小节的编号。 */
function splitChapter(folder: string, rootId: string) {
  const state = readSuboutline(folder, rootId);
  if (state.status !== "ready" || !state.outlineConfirmationId)
    throw new Error("一级目录应可细化");
  const saved = confirmSuboutline(folder, rootId, {
    outlineConfirmationId: state.outlineConfirmationId,
    expectedSnapshotId: null,
    nodes: [
      { title: "服务准备", children: [] },
      { title: "服务实施", children: [{ title: "现场巡检" }] },
    ],
  });
  if (saved.status !== "saved" || !saved.state.saved)
    throw new Error("应允许确认二三级目录");
  const [preparation, implementation] = saved.state.saved.nodes;
  return {
    preparation: preparation.id,
    inspection: implementation.children[0].id,
    nodes: saved.state.saved.nodes,
    snapshotId: saved.state.saved.id,
    outlineConfirmationId: state.outlineConfirmationId,
  };
}

test("相邻章节提要只带同章前后两节，正文依据变了就只留标题", async () => {
  const project = await prepareWritingProject();
  try {
    const [rootA, rootB] = project.chapters;
    const parts = splitChapter(project.folder, rootA);
    savePlan(project.folder, parts.preparation);
    savePlan(project.folder, parts.inspection);

    // 邻居还没采用正文：只给编号和标题，不编提要。
    const before = readSectionModelMaterial(project.folder, parts.inspection);
    if (before.status !== "ready") throw new Error("样本材料应可准备");
    expect(before.data.neighbors).toEqual([
      { position: "previous", number: "1.1", title: "服务准备" },
    ]);

    const draft = readSectionDraft(project.folder, parts.preparation);
    if (draft.review.status !== "ready") throw new Error("小节应可起草");
    const candidate = generateSectionCandidate(
      project.folder,
      parts.preparation,
      draft.review.basisKey,
    );
    adoptSectionCandidate(project.folder, parts.preparation, candidate.id);

    const after = readSectionModelMaterial(project.folder, parts.inspection);
    if (after.status !== "ready") throw new Error("样本材料应可准备");
    expect(after.data.neighbors).toHaveLength(1);
    expect(after.data.neighbors?.[0]).toMatchObject({
      position: "previous",
      number: "1.1",
      title: "服务准备",
    });
    expect(after.data.neighbors?.[0].excerpt?.length).toBeGreaterThan(0);
    // 相邻提要只带文字，不外发章节编号、计划编号或正文版本。
    expect(after.materialJson).not.toContain(parts.preparation);
    expect(after.materialJson).not.toContain(candidate.id);

    // 反方向同样成立：后一节只带标题，因为前一节还没写。
    const reverse = readSectionModelMaterial(project.folder, parts.preparation);
    if (reverse.status !== "ready") throw new Error("样本材料应可准备");
    expect(reverse.data.neighbors).toEqual([
      { position: "next", number: "1.2.1", title: "现场巡检" },
    ]);

    // 跨章不取：另一章的小节读起来不相邻，不该塞进材料。
    const other = readSectionModelMaterial(project.folder, rootB);
    if (other.status !== "ready") throw new Error("样本材料应可准备");
    expect(other.data.neighbors).toBeUndefined();

    // 改名换掉 nodeKey，前一节的正文写的已是旧口径：只保留标题。
    // 保留原编号只改标题，否则小节会被当成新节点、原章节直接退出写作。
    const renamed = confirmSuboutline(project.folder, rootA, {
      outlineConfirmationId: parts.outlineConfirmationId,
      expectedSnapshotId: parts.snapshotId,
      nodes: parts.nodes.map(({ id, title, children }) => ({
        id,
        title: title === "服务准备" ? "服务准备与交底" : title,
        children: children.map((child) => ({ ...child })),
      })),
    });
    if (renamed.status !== "saved") throw new Error("改名应可保存");
    const stale = readSectionModelMaterial(project.folder, parts.inspection);
    if (stale.status !== "ready")
      throw new Error("样本材料应可准备：" + stale.status);
    expect(stale.data.neighbors).toEqual([
      { position: "previous", number: "1.1", title: "服务准备与交底" },
    ]);
  } finally {
    project.cleanup();
  }
});

test("相邻提要首段含敏感标注不留正文，超长只截前两百字", async () => {
  const project = await prepareWritingProject();
  try {
    const [rootA] = project.chapters;
    const parts = splitChapter(project.folder, rootA);
    savePlan(project.folder, parts.preparation);
    savePlan(project.folder, parts.inspection);
    const plan = readSectionDraft(project.folder, parts.preparation);
    if (plan.review.status !== "ready") throw new Error("小节应可起草");
    const candidate = generateSectionCandidate(
      project.folder,
      parts.preparation,
      plan.review.basisKey,
    );
    const adopted = adoptSectionCandidate(
      project.folder,
      parts.preparation,
      candidate.id,
    );

    const overwrite = (paragraphs: string[]) => {
      const db = new DatabaseSync(join(project.folder, "project.db"));
      try {
        db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
        db.prepare(
          "INSERT INTO section_body_edit (id,adoption_id,parent_body_id,paragraphs_json,saved_at) VALUES (?,?,?,?,?)",
        ).run(
          "edit-" + paragraphs.length + "-" + paragraphs[0].length,
          adopted.id,
          adopted.body.id,
          JSON.stringify(paragraphs),
          new Date().toISOString(),
        );
        db.exec("COMMIT");
      } finally {
        db.close();
      }
    };

    overwrite(["联系电话：13900139000"]);
    const sensitive = readSectionModelMaterial(
      project.folder,
      parts.inspection,
    );
    if (sensitive.status !== "ready") throw new Error("样本材料应可准备");
    expect(sensitive.data.neighbors).toEqual([
      { position: "previous", number: "1.1", title: "服务准备" },
    ]);

    overwrite(["巡".repeat(300)]);
    const long = readSectionModelMaterial(project.folder, parts.inspection);
    if (long.status !== "ready") throw new Error("样本材料应可准备");
    expect(long.data.neighbors?.[0].excerpt).toBe("巡".repeat(200));
    expect(long.data.neighbors?.[0].truncated).toBe(true);
  } finally {
    project.cleanup();
  }
});

/** 目录里该章的第一个叶节点，用于核对顺序；调用前须已确认子目录。 */
test("写作目录里的叶节点顺序与相邻提要一致", async () => {
  const project = await prepareWritingProject();
  try {
    const [rootA] = project.chapters;
    const parts = splitChapter(project.folder, rootA);
    const leaves = readWritingOutline(project.folder).filter(
      ({ isLeaf, rootId }) => isLeaf && rootId === rootA,
    );
    expect(leaves.map(({ number, title }) => ({ number, title }))).toEqual([
      { number: "1.1", title: "服务准备" },
      { number: "1.2.1", title: "现场巡检" },
    ]);
    expect(leaves[1].id).toBe(parts.inspection);
  } finally {
    project.cleanup();
  }
});

test("相邻模型正文按当前计划核对，改计划后不再外发旧首段", async () => {
  const project = await prepareWritingProject();
  try {
    const { folder, chapters } = project;
    const { preparation, inspection } = splitChapter(folder, chapters[0]);
    savePlan(folder, preparation);
    savePlan(folder, inspection);
    const run = await runModelBody(
      project,
      preparation,
      "- 准备材料\n\n每月组织一次现场交底。",
    );
    run.adopt();
    const material = () => {
      const result = readSectionModelMaterial(folder, inspection);
      if (result.status !== "ready") throw new Error(result.status);
      return result;
    };
    const before = material();
    expect(before.data.neighbors?.[0].excerpt).toBe("每月组织一次现场交底。");
    saveFigurePlan(project, preparation);
    expect(readSectionDraft(folder, preparation).adoptedNeedsReview).toBe(true);
    const after = material();
    expect(after.data.neighbors).toEqual([
      { position: "previous", number: "1.1", title: "服务准备" },
    ]);
    expect(after.inputKey).toBe(before.inputKey);
    expect(after.reviewKey).not.toBe(before.reviewKey);
  } finally {
    project.cleanup();
  }
});
