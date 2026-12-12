import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { importKnowledgeDocuments } from "../../apps/desktop/src/main/modules/library/knowledge";
import { withLibrary } from "../../apps/desktop/src/main/modules/library/library-db";
import { addProjectKnowledgeReference } from "../../apps/desktop/src/main/modules/library/knowledge-references";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { readSectionGenerationInput } from "../../apps/desktop/src/main/modules/writing/section-generation-input";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { prepareWritingProject } from "./support/writing-project";

let root: string;
let libraryFile: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "section-knowledge-"));
  libraryFile = join(root, "library", "library.db");
});
afterEach(() => {
  configureLibraryPath(null);
  rmSync(root, { recursive: true, force: true });
});

async function importKnowledge(): Promise<string> {
  const path = join(root, "巡检作业指导书.md");
  writeFileSync(
    path,
    [
      "# 巡检频次",
      "",
      "每日巡检一次，每周汇总巡检记录。",
      "",
      "# 应急处置",
      "",
      "发现异常两小时内到场处置。",
      "",
      "# 备品备件",
      "",
      "常用备件保持一个季度的库存。",
    ].join("\n"),
  );
  const result = await importKnowledgeDocuments(
    libraryFile,
    { category: "技术方案" },
    [path],
  );
  if (result.status !== "imported" || !result.documents.length)
    throw new Error("样本知识应导入成功");
  return result.documents[0].id;
}

function referenceAndPlan(
  project: { folder: string },
  chapterId: string,
  id: string,
) {
  addProjectKnowledgeReference(project.folder, libraryFile, id);
  const state = readSectionWritingPlan(project.folder, chapterId);
  if (state.review.status !== "ready" || !state.saved)
    throw new Error("样本计划和依据应已就绪");
  return saveSectionWritingPlan(project.folder, chapterId, {
    basisKey: state.review.basisKey,
    expectedPlanId: state.saved.id,
    plan: { ...state.saved.plan, knowledgeIds: [id] },
  });
}

test("计划引用的知识按节检索分块进入材料，内部编号不外发", async () => {
  const project = await prepareWritingProject();
  try {
    const documentId = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapterId] = project.chapters;
    referenceAndPlan(project, chapterId, documentId);

    const input = readSectionGenerationInput(project.folder, chapterId);
    if (input.status !== "ready") throw new Error("写作输入应已就绪");
    expect(input.knowledge.length).toBeGreaterThan(0);
    expect(input.knowledge.length).toBeLessThanOrEqual(2);
    expect(
      input.knowledge.every(({ documentId: id }) => id === documentId),
    ).toBe(true);
    expect(input.knowledgeSkipped).toEqual([]);

    const material = readSectionModelMaterial(project.folder, chapterId);
    if (material.status !== "ready") throw new Error("材料应已就绪");
    expect(material.data.knowledge).toHaveLength(input.knowledge.length);
    expect(material.data.knowledge?.[0]).toMatchObject({
      id: "knowledge-1",
      documentTitle: "巡检作业指导书",
    });
    // 文档编号、版号和原件位置只留在本机。
    expect(material.materialJson).not.toMatch(new RegExp(documentId));
    expect(material.knowledgeRefs).toEqual(
      input.knowledge.map((passage, index) => ({
        id: "knowledge-" + (index + 1),
        ref: { documentId, version: passage.documentVersion },
      })),
    );
  } finally {
    project.cleanup();
  }
});

test("文档索引未完成时不进材料，只记下跳过的文档", async () => {
  const project = await prepareWritingProject();
  try {
    const documentId = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapterId] = project.chapters;
    referenceAndPlan(project, chapterId, documentId);
    withLibrary(libraryFile, (db) => {
      db.prepare(
        "UPDATE knowledge_document SET status='failed' WHERE id=?",
      ).run(documentId);
    });

    const input = readSectionGenerationInput(project.folder, chapterId);
    if (input.status !== "ready") throw new Error("写作输入应已就绪");
    expect(input.knowledge).toEqual([]);
    expect(input.knowledgeSkipped).toEqual([
      { documentId, reason: "not_ready" },
    ]);
    const material = readSectionModelMaterial(project.folder, chapterId);
    if (material.status !== "ready") throw new Error("材料应仍可准备");
    expect(material.data.knowledge).toBeUndefined();
  } finally {
    project.cleanup();
  }
});

test("文档被删除后按缺失跳过，不阻断材料准备", async () => {
  const project = await prepareWritingProject();
  try {
    const documentId = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapterId] = project.chapters;
    referenceAndPlan(project, chapterId, documentId);
    const db = new DatabaseSync(libraryFile);
    try {
      db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      db.prepare("DELETE FROM knowledge_document WHERE id=?").run(documentId);
      db.exec("COMMIT");
    } finally {
      db.close();
    }

    const input = readSectionGenerationInput(project.folder, chapterId);
    if (input.status !== "ready") throw new Error("写作输入应已就绪");
    expect(input.knowledge).toEqual([]);
    expect(input.knowledgeSkipped).toEqual([{ documentId, reason: "missing" }]);
  } finally {
    project.cleanup();
  }
});
