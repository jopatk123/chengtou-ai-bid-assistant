import { extractBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import {
  freezeDraftExport,
  previewDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import { adoptSectionLength } from "../../apps/desktop/src/main/modules/writing/section-length-adopt";
import { readSectionLengthMaterialReview } from "../../apps/desktop/src/main/modules/writing/section-length-material";
import { SectionLengthRunner } from "../../apps/desktop/src/main/modules/writing/section-length-runner";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import {
  deleteKnowledgeDocument,
  importKnowledgeDocuments,
} from "../../apps/desktop/src/main/modules/library/knowledge";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionBatchRunner } from "../../apps/desktop/src/main/modules/writing/section-batch-runner";
import { removeProjectKnowledgeReference } from "../../apps/desktop/src/main/modules/library/knowledge-references";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  adoptModelSectionCandidate,
  readSectionDraft,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  prepareWritingProject,
  runModelBody,
  referenceKnowledge,
  reply,
  saveKnowledgePlan,
} from "./support/writing-project";

let root: string;
let libraryFile: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "section-knowledge-deps-"));
  libraryFile = join(root, "library", "library.db");
});
afterEach(() => {
  configureLibraryPath(null);
  rmSync(root, { recursive: true, force: true });
});

async function importKnowledge(tag = "A"): Promise<string> {
  const path = join(root, `作业指导书-${tag}.md`);
  writeFileSync(
    path,
    [
      "# 巡检频次",
      "",
      `每日巡检一次，每周汇总巡检记录（${tag}）。`,
      "# 汇总",
      "每周复核一次。",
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

function bumpDocumentVersion(documentId: string, status = "ready") {
  const db = new DatabaseSync(libraryFile);
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    db.prepare(
      "UPDATE knowledge_document SET version=version+1,status=? WHERE id=?",
    ).run(status, documentId);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

function dropDocument(documentId: string) {
  const db = new DatabaseSync(libraryFile);
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    db.prepare("DELETE FROM knowledge_document WHERE id=?").run(documentId);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

function dependencyRows(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return db
      .prepare(
        "SELECT dep_type,dep_id,dep_version FROM dependency ORDER BY dep_type,dep_id",
      )
      .all()
      .map((row) => ({
        type: String(row.dep_type),
        id: String(row.dep_id),
        version: Number(row.dep_version),
      }));
  } finally {
    db.close();
  }
}

async function adoptWithKnowledge(
  project: Awaited<ReturnType<typeof prepareWritingProject>>,
  chapterId: string,
  knowledgeId: string,
) {
  const material = readSectionModelMaterial(project.folder, chapterId);
  if (material.status !== "ready") throw new Error("样本材料应可准备");
  const send = vi
    .fn<typeof completeText>()
    .mockResolvedValue(
      reply("每日巡检一次，每周复核一次。", [], ["knowledge-1", "knowledge-2"]),
    );
  const runner = new SectionModelRunner(project.config, send);
  const runId = randomUUID();
  await expect(
    runner.generate(project.folder, chapterId, {
      runId,
      reviewKey: material.reviewKey,
      settingsRevision: project.settingsRevision,
    }),
  ).resolves.toMatchObject({ status: "stored", run: { status: "completed" } });
  const adopted = adoptModelSectionCandidate(project.folder, chapterId, {
    candidateId: runId,
    expectedBodyId: null,
  });
  return { adopted, runner, material, knowledgeId };
}

test("同篇知识引用两块时只记一条正文依赖，文档改版后该正文待复核", async () => {
  const project = await prepareWritingProject();
  try {
    const documentId = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapterId] = project.chapters;
    referenceKnowledge(project, [documentId]);
    saveKnowledgePlan(project, chapterId, [documentId]);

    const { adopted } = await adoptWithKnowledge(
      project,
      chapterId,
      documentId,
    );
    expect(dependencyRows(project.folder)).toEqual([
      { type: "knowledge", id: documentId, version: 1 },
    ]);
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      false,
    );

    bumpDocumentVersion(documentId);
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      true,
    );
    expect(adopted.id).toBeTruthy();
  } finally {
    project.cleanup();
  }
});

test("文档索引失败或被删除后，引用它的正文待复核", async () => {
  const project = await prepareWritingProject();
  try {
    const documentId = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapterId] = project.chapters;
    referenceKnowledge(project, [documentId]);
    saveKnowledgePlan(project, chapterId, [documentId]);
    await adoptWithKnowledge(project, chapterId, documentId);
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      false,
    );

    bumpDocumentVersion(documentId, "failed");
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      true,
    );

    const second = await prepareWritingProject();
    try {
      const id = await importKnowledge("B");
      configureLibraryPath(libraryFile);
      const [otherChapter] = second.chapters;
      referenceKnowledge(second, [id]);
      saveKnowledgePlan(second, otherChapter, [id]);
      await adoptWithKnowledge(second, otherChapter, id);
      dropDocument(id);
      expect(
        readSectionDraft(second.folder, otherChapter).adoptedNeedsReview,
      ).toBe(true);
    } finally {
      second.cleanup();
    }
  } finally {
    project.cleanup();
  }
});

test("文档在采用前变化时拒绝采用旧候选", async () => {
  const project = await prepareWritingProject();
  try {
    const documentId = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapterId] = project.chapters;
    referenceKnowledge(project, [documentId]);
    saveKnowledgePlan(project, chapterId, [documentId]);

    const material = readSectionModelMaterial(project.folder, chapterId);
    if (material.status !== "ready") throw new Error("样本材料应可准备");
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(reply("每日巡检一次。", [], ["knowledge-1"]));
    const runner = new SectionModelRunner(project.config, send);
    const runId = randomUUID();
    await runner.generate(project.folder, chapterId, {
      runId,
      reviewKey: material.reviewKey,
      settingsRevision: project.settingsRevision,
    });

    bumpDocumentVersion(documentId);
    expect(() =>
      adoptModelSectionCandidate(project.folder, chapterId, {
        candidateId: runId,
        expectedBodyId: null,
      }),
    ).toThrow("知识文档已变化");
  } finally {
    project.cleanup();
  }
});

test("移除项目引用后，正文和单节候选均待复核，批量清单不再视为已有有效候选", async () => {
  const project = await prepareWritingProject();
  try {
    const id = await importKnowledge();
    configureLibraryPath(libraryFile);
    const [chapter] = project.chapters;
    referenceKnowledge(project, [id]);
    saveKnowledgePlan(project, chapter, [id]);
    const { runner } = await adoptWithKnowledge(project, chapter, id);
    const batch = new SectionBatchRunner(runner, project.config);
    expect(batch.preview(project.folder)[0].hasCandidate).toBe(true);
    removeProjectKnowledgeReference(project.folder, id);
    expect(readSectionDraft(project.folder, chapter).adoptedNeedsReview).toBe(
      true,
    );
    expect(runner.read(project.folder, chapter).candidate?.needsReview).toBe(
      true,
    );
    expect(batch.preview(project.folder)[0].hasCandidate).toBe(false);
    const store = new ProjectStore(project.root);
    expect(store.knowledgeUsage(id)).toMatchObject({
      unavailable: 0,
      projects: [{ chapters: [expect.stringMatching(/^1 /)] }],
    });
    referenceKnowledge(project, [id]);
    expect(readSectionDraft(project.folder, chapter).adoptedNeedsReview).toBe(
      false,
    );
  } finally {
    project.cleanup();
  }
});

test("扩写沿用知识依赖，删除后新导出不含旧正文，历史快照仍能重导", async () => {
  const project = await prepareWritingProject();
  try {
    const {
      folder,
      chapters: [chapter],
    } = project;
    const id = await importKnowledge();
    configureLibraryPath(libraryFile);
    referenceKnowledge(project, [id]);
    saveKnowledgePlan(project, chapter, [id]);
    const { adopted } = await adoptWithKnowledge(project, chapter, id);
    const review = readSectionLengthMaterialReview(folder, chapter, "expand");
    if (review.status !== "ready") throw new Error("应可扩写");
    const text = "每日巡检一次，每周汇总巡检记录并进行复核。";
    const send = vi.fn<typeof completeText>().mockResolvedValue(reply(text));
    const runner = new SectionLengthRunner(project.config, send);
    const runId = randomUUID();
    await expect(
      runner.adjust(folder, chapter, {
        runId,
        direction: "expand",
        reviewKey: review.reviewKey,
        settingsRevision: project.settingsRevision,
      }),
    ).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    expect(JSON.parse(send.mock.calls[0][1][1].content)).not.toHaveProperty(
      "knowledge",
    );
    adoptSectionLength(folder, chapter, {
      candidateId: runId,
      expectedBodyId: adopted.body.id,
    });
    const freeze = () => {
      const preview = previewDraftExport(folder);
      if (preview.status !== "ready") throw new Error("应可导出");
      return freezeDraftExport(folder, preview.reviewKey).id;
    };
    const before = freeze();
    expect(deleteKnowledgeDocument(libraryFile, id)).toEqual({
      status: "deleted",
    });
    expect(readSectionDraft(folder, chapter).adoptedNeedsReview).toBe(true);
    expect(previewDraftExport(folder)).toMatchObject({
      status: "no_current_body",
    });
    const other = "仅本章有效的服务说明。";
    (await runModelBody(project, project.chapters[1], other)).adopt();
    expect(previewDraftExport(folder)).toMatchObject({
      status: "ready",
      snapshot: { chapters: [{ status: "stale" }, { status: "ready" }] },
    });
    const after = freeze();
    const content = async (snapshotId: string) =>
      (await extractBlocks(await renderFrozenDraftExport(folder, snapshotId)))
        .map((block) => block.text)
        .join("\n");
    const current = await content(after);
    expect(current).toContain(other);
    expect(current).not.toContain(text);
    expect(await content(before)).toContain(text);
  } finally {
    project.cleanup();
  }
});

test("核对后移除引用或发现知识片段含敏感信息，不创建请求或调用模型", async () => {
  const project = await prepareWritingProject();
  try {
    const id = await importKnowledge();
    configureLibraryPath(libraryFile);
    const {
      folder,
      chapters: [chapter],
    } = project;
    referenceKnowledge(project, [id]);
    saveKnowledgePlan(project, chapter, [id]);
    const material = readSectionModelMaterial(folder, chapter);
    if (material.status !== "ready") throw new Error("应可预览");
    const send = vi.fn<typeof completeText>();
    const runner = new SectionModelRunner(project.config, send);
    const generate = () =>
      runner.generate(folder, chapter, {
        runId: randomUUID(),
        settingsRevision: project.settingsRevision,
        reviewKey: material.reviewKey,
      });
    removeProjectKnowledgeReference(folder, id);
    await expect(generate()).resolves.toEqual({ status: "input_changed" });
    referenceKnowledge(project, [id]);
    const db = new DatabaseSync(libraryFile);
    try {
      db.exec("UPDATE knowledge_chunk SET text='联系电话：13800000000'");
    } finally {
      db.close();
    }
    expect(readSectionModelMaterial(folder, chapter)).toEqual({
      status: "sensitive_material",
    });
    await expect(generate()).resolves.toEqual({ status: "input_changed" });
    expect(send).not.toHaveBeenCalled();
    expect(runner.read(folder, chapter).latest).toBeNull();
  } finally {
    project.cleanup();
  }
});
