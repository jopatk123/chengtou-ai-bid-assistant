import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { withLibrary } from "../../apps/desktop/src/main/modules/library/library-db";
import { afterEach, expect, test } from "vitest";
import { MAX_PLAN_KNOWLEDGE, type SectionPlanInput } from "@chengtou/contracts";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { prepareWritingProject } from "./support/writing-project";

afterEach(() => configureLibraryPath(null));

/** 项目引用的文档只记 ID、版号和标题快照，不复制资料库正文。 */
function referenceKnowledge(folder: string, ids: readonly string[]) {
  const file = join(folder, "..", "library.db");
  configureLibraryPath(file);
  withLibrary(file, (library) => {
    for (const id of ids)
      library
        .prepare(
          "INSERT INTO knowledge_document (id,name,category,source_name,source_path,source_sha256,status,imported_at,updated_at) VALUES (?,?,'技术方案',?,?,?,'ready','now','now')",
        )
        .run(id, id, id, id, id);
  });
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const insert = db.prepare(
      "INSERT INTO knowledge_reference (document_id,document_version,title,category,referenced_at) VALUES (?,?,?,?,?)",
    );
    for (const id of ids)
      insert.run(id, 1, "知识-" + id, "技术方案", new Date().toISOString());
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

function readSaved(folder: string, chapterId: string) {
  const state = readSectionWritingPlan(folder, chapterId);
  if (!state.saved) throw new Error("样本计划应已保存");
  return state.saved;
}

function save(
  folder: string,
  chapterId: string,
  plan: SectionPlanInput,
): SectionPlanInput {
  const state = readSectionWritingPlan(folder, chapterId);
  if (state.review.status !== "ready") throw new Error("样本依据应已就绪");
  return saveSectionWritingPlan(folder, chapterId, {
    basisKey: state.review.basisKey,
    expectedPlanId: readSaved(folder, chapterId).id,
    plan,
  }).plan;
}

test("计划按保存顺序记下项目已引用的知识文档", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    referenceKnowledge(project.folder, ["doc-a", "doc-b"]);
    const saved = readSaved(project.folder, chapterId);
    expect(saved.plan.knowledgeIds).toEqual([]);

    const next = save(project.folder, chapterId, {
      ...saved.plan,
      knowledgeIds: ["doc-b", "doc-a"],
    });
    expect(next.knowledgeIds).toEqual(["doc-b", "doc-a"]);
    expect(readSaved(project.folder, chapterId).plan.knowledgeIds).toEqual([
      "doc-b",
      "doc-a",
    ]);

    const cleared = save(project.folder, chapterId, {
      ...next,
      knowledgeIds: [],
    });
    expect(cleared.knowledgeIds).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("知识引用拒绝未引用文档、重复编号和超量", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    referenceKnowledge(project.folder, ["doc-a"]);
    const saved = readSaved(project.folder, chapterId);

    expect(() =>
      save(project.folder, chapterId, {
        ...saved.plan,
        knowledgeIds: ["doc-missing"],
      }),
    ).toThrow("知识引用须来自项目已引用的资料库文档");
    expect(() =>
      save(project.folder, chapterId, {
        ...saved.plan,
        knowledgeIds: ["doc-a", "doc-a"],
      }),
    ).toThrow("知识引用不能重复");
    expect(() =>
      save(project.folder, chapterId, {
        ...saved.plan,
        // 数量先于逐项校验，重复编号不影响这条断言。
        knowledgeIds: new Array<string>(MAX_PLAN_KNOWLEDGE + 1).fill("doc-a"),
      }),
    ).toThrow("知识引用最多");
    expect(readSaved(project.folder, chapterId).plan.knowledgeIds).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("旧客户端省略知识字段时按空引用保存", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const saved = readSaved(project.folder, chapterId);
    const legacy = { ...saved.plan } as Partial<SectionPlanInput>;
    delete legacy.knowledgeIds;
    const written = save(project.folder, chapterId, legacy as SectionPlanInput);
    expect(written.knowledgeIds).toEqual([]);
  } finally {
    project.cleanup();
  }
});
