import { randomUUID } from "node:crypto";
import { FactDraftRunner } from "../../apps/desktop/src/main/modules/facts/fact-draft-runner";
import { adoptFactDraft } from "../../apps/desktop/src/main/modules/facts/fact-draft-adopt";
import {
  confirmFactSheet,
  readFactSheet,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import { readQuotableFacts } from "../../apps/desktop/src/main/modules/facts/quotable-facts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { saveLibraryCertificate } from "../../apps/desktop/src/main/modules/library/certificates";
import { saveLibraryProfile } from "../../apps/desktop/src/main/modules/library/company-profile";
import { importKnowledgeDocuments } from "../../apps/desktop/src/main/modules/library/knowledge";
import {
  addProjectKnowledgeReference,
  removeProjectKnowledgeReference,
} from "../../apps/desktop/src/main/modules/library/knowledge-references";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryPerformance } from "../../apps/desktop/src/main/modules/library/performances";
import { readFactDraftBasis } from "../../apps/desktop/src/main/modules/facts/fact-draft-basis";
import { readKnowledgeUsage } from "../../apps/desktop/src/main/modules/library/knowledge-usage";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  adoptModelSectionCandidate,
  readSectionDraft,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import { prepareWritingProject, reply } from "./support/writing-project";

let root: string;
let libraryFile: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fact-draft-library-"));
  libraryFile = join(root, "library", "library.db");
});
afterEach(() => {
  configureLibraryPath(null);
  rmSync(root, { recursive: true, force: true });
});

function basisOf(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readFactDraftBasis(db);
  } finally {
    db.close();
  }
}

function seedLibrary() {
  expect(
    saveLibraryProfile(libraryFile, {
      name: "杭州城市照明工程有限公司",
      legalRepresentative: null,
      address: "杭州市西湖区文三路 1 号",
      contactPerson: null,
    }),
  ).toMatchObject({ status: "saved" });
  expect(
    saveLibraryCertificate(libraryFile, {
      name: "城市及道路照明工程专业承包一级",
      number: "D235001",
      issuer: "浙江省住房和城乡建设厅",
      validFrom: "2023-07-01",
      validUntil: "2028-06-30",
      category: "施工资质",
      imageAssetIds: [],
      notes: "联系电话：13900139000",
    }),
  ).toMatchObject({ status: "saved" });
  expect(
    saveLibraryPerformance(libraryFile, {
      projectName: "西湖区路灯改造",
      clientName: "西湖区城管局",
      amountWan: 1200,
      completedAt: "2024-06",
      role: "总承包",
      proofAssetIds: [],
      description: "营业收入：5000 万元",
    }),
  ).toMatchObject({ status: "saved" });
}

test("资信库摘要进入事实起草材料，编号、联系方式与财务值不进", async () => {
  const project = await prepareWritingProject();
  try {
    seedLibrary();
    configureLibraryPath(libraryFile);
    const basis = basisOf(project.folder);
    if (basis.status !== "ready") throw new Error("样本依据应已就绪");
    const material = JSON.parse(basis.materialJson);
    expect(material.library).toEqual({
      company: { name: "杭州城市照明工程有限公司" },
      certificates: [
        {
          name: "城市及道路照明工程专业承包一级",
          category: "施工资质",
        },
      ],
      performances: [{ projectName: "西湖区路灯改造", completedAt: "2024-06" }],
    });
    expect(basis.materialJson).not.toContain("D235001");
    expect(basis.materialJson).not.toContain("13900139000");
    expect(basis.materialJson).not.toContain("5000 万元");
    expect(basis.materialJson).not.toContain("1200");
    expect(basis.materialJson).not.toContain("联系人");
    expect(basis.librarySummary).toEqual({
      company: true,
      certificates: 1,
      performances: 1,
    });
  } finally {
    project.cleanup();
  }
});

test("项目引用的知识片段进入起草材料，文档改版后退出材料", async () => {
  const project = await prepareWritingProject();
  try {
    const path = join(root, "巡检作业指导书.md");
    writeFileSync(path, "# 巡检频次\n\n每日巡检一次，每周汇总巡检记录。\n");
    const imported = await importKnowledgeDocuments(
      libraryFile,
      { category: "技术方案" },
      [path],
    );
    if (imported.status !== "imported" || !imported.documents.length)
      throw new Error("样本知识应导入成功");
    const documentId = imported.documents[0].id;
    configureLibraryPath(libraryFile);
    addProjectKnowledgeReference(project.folder, libraryFile, documentId);

    const basis = basisOf(project.folder);
    if (basis.status !== "ready") throw new Error("引用知识后应可起草");
    const material = JSON.parse(basis.materialJson);
    expect(material.knowledge.length).toBeGreaterThan(0);
    expect(material.knowledge[0]).toMatchObject({
      id: "knowledge-1",
      documentTitle: "巡检作业指导书",
    });
    expect(basis.materialJson).not.toContain(documentId);

    const db = new DatabaseSync(libraryFile);
    try {
      db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
      db.prepare(
        "UPDATE knowledge_document SET version=version+1 WHERE id=?",
      ).run(documentId);
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    const changed = basisOf(project.folder);
    if (changed.status !== "ready") throw new Error("改版后仍可起草");
    expect(JSON.parse(changed.materialJson).knowledge).toEqual([]);
    expect(changed.basisKey).not.toBe(basis.basisKey);
  } finally {
    project.cleanup();
  }
});

test("资信库变化使旧候选失效，没有资料库时材料照常准备", async () => {
  const project = await prepareWritingProject();
  try {
    configureLibraryPath(libraryFile);
    const empty = basisOf(project.folder);
    if (empty.status !== "ready") throw new Error("没有资料库也应可起草");
    expect(JSON.parse(empty.materialJson).library).toEqual({
      company: null,
      certificates: [],
      performances: [],
    });
    expect(empty.librarySummary).toEqual({
      company: false,
      certificates: 0,
      performances: 0,
    });

    seedLibrary();
    const seeded = basisOf(project.folder);
    if (seeded.status !== "ready") throw new Error("有资料库也应可起草");
    expect(seeded.basisKey).not.toBe(empty.basisKey);

    expect(
      saveLibraryProfile(libraryFile, {
        name: "杭州城市照明集团",
        legalRepresentative: null,
        address: "杭州市西湖区文三路 1 号",
        contactPerson: null,
      }),
    ).toMatchObject({ status: "saved" });
    const renamed = basisOf(project.folder);
    if (renamed.status !== "ready") throw new Error("改名后应可起草");
    expect(JSON.parse(renamed.materialJson).library.company).toEqual({
      name: "杭州城市照明集团",
    });
    expect(renamed.basisKey).not.toBe(seeded.basisKey);
  } finally {
    project.cleanup();
  }
});

test("起草只能摘取实际材料，知识移除后只复核引用它的事实", async () => {
  const project = await prepareWritingProject();
  const { folder } = project;
  try {
    seedLibrary();
    const path = join(root, "维护指南.md");
    writeFileSync(path, "# 巡检频次\n\n每日巡检一次。\n");
    const imported = await importKnowledgeDocuments(
      libraryFile,
      { category: "技术方案" },
      [path],
    );
    if (imported.status !== "imported") throw new Error("导入失败");
    const document = imported.documents[0];
    configureLibraryPath(libraryFile);
    addProjectKnowledgeReference(folder, libraryFile, document.id);
    const items = [
      ["频次", "service", "每日巡检一次", "knowledge"],
      ["公司", "company", "杭州城市照明工程有限公司", "credential"],
      ["虚构资质", "qualification", "不存在的资质", "credential"],
      ["虚构举措", "service", "每小时巡检一次", "knowledge"],
      ["项目经理", "person", "张某", "tender"],
      ["报价", "price", "10 万元", "knowledge"],
      ["虚构承诺", "service", "24 小时到场", "tender"],
    ].map(([label, category, value, sourceKind]) => ({
      label,
      category,
      value,
      sourceKind,
      sourceNote: "模型说明",
      hardRequirement: label === "虚构承诺",
    }));
    const runner = new FactDraftRunner(project.config, async () => ({
      ok: true,
      content: JSON.stringify({ groups: [{ title: "运维", items }] }),
      elapsedMs: 1,
    }));
    const before = runner.read(folder);
    const runId = randomUUID();
    await runner.run(folder, {
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
      runId,
    });
    const candidates = runner.read(folder).draft!.groups[0].items;
    expect(candidates.map((item) => item.value)).toEqual([
      "每日巡检一次",
      "杭州城市照明工程有限公司",
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(candidates[0].sourceNote).toContain("维护指南");
    expect(candidates.slice(2).every((item) => item.blockedReason)).toBe(true);
    expect(
      adoptFactDraft(folder, {
        runId,
        expectedVersion: 0,
        items: candidates.slice(0, 2),
      }).status,
    ).toBe("adopted");
    confirmFactSheet(folder, { expectedVersion: 1 });
    expect(readFactSheet(folder).needsReview).toBe(false);
    // 正文仅引用事实，仍能追到该事实的知识来源。
    const chapter = project.chapters[0];
    const material = readSectionModelMaterial(folder, chapter);
    if (material.status !== "ready") throw new Error(material.status);
    const sectionRun = randomUUID();
    const writer = new SectionModelRunner(project.config, async () =>
      reply("每日巡检一次。", ["fact-1"]),
    );
    await writer.generate(folder, chapter, {
      runId: sectionRun,
      settingsRevision: project.settingsRevision,
      reviewKey: material.reviewKey,
    });
    adoptModelSectionCandidate(folder, chapter, {
      candidateId: sectionRun,
      expectedBodyId: null,
    });
    expect(readSectionDraft(folder, chapter).adoptedNeedsReview).toBe(false);
    expect(
      readKnowledgeUsage([project], document.id).projects[0].chapters,
    ).toHaveLength(1);
    removeProjectKnowledgeReference(folder, document.id);
    expect(readSectionDraft(folder, chapter).adoptedNeedsReview).toBe(true);
    expect(runner.read(folder).findings).toBe("stale");
    const sheet = readFactSheet(folder);
    expect(sheet.items.map((item) => item.status)).toEqual([
      "stale",
      "confirmed",
    ]);
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      expect(readQuotableFacts(db).map((item) => item.label)).toEqual(["公司"]);
    } finally {
      db.close();
    }
    expect(adoptFactDraft(folder, { runId, expectedVersion: 1 }).status).toBe(
      "input_changed",
    );
    expect(
      confirmFactSheet(folder, { expectedVersion: 1 }).sheet.needsReview,
    ).toBe(false);
  } finally {
    project.cleanup();
  }
});
