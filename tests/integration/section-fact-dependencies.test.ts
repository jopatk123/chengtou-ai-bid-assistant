import { setLegacyVerification } from "./support/legacy-fact";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { readFactReferences } from "../../apps/desktop/src/main/modules/facts/fact-references";
import {
  confirmFactSheet,
  readFactSheet,
  saveFactSheet,
  verifyFactItems,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import { readWritingOutline } from "../../apps/desktop/src/main/modules/outline/writing-outline";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  adoptModelSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import { prepareWritingProject, reply } from "./support/writing-project";

const GROUP_ID = "g-service";
const QUOTED_ID = "f-quoted";
const OTHER_ID = "f-other";

/** 两条已确认的事实：一条会被正文引用，一条不会。 */
function seedSheet(folder: string) {
  const saved = saveFactSheet(folder, {
    expectedVersion: 0,
    defaultStrategy: "placeholder",
    groups: [{ id: GROUP_ID, title: "服务承诺" }],
    items: [
      {
        id: QUOTED_ID,
        groupId: GROUP_ID,
        label: "响应时间",
        value: "接到通知后 2 小时内到场",
        valueStrategy: "inherit",
        sourceKind: "tender",
        sourceRef: { note: "服务要求条款" },
      },
      {
        id: OTHER_ID,
        groupId: GROUP_ID,
        label: "内部备注",
        value: "仅供内部核对",
        valueStrategy: "inherit",
        sourceKind: "user",
        sourceRef: { note: "人工录入" },
      },
    ],
  });
  if (saved.status !== "saved") throw new Error("事实表应可保存");
  expect(
    confirmFactSheet(folder, { expectedVersion: saved.sheet.version }).status,
  ).toBe("confirmed");
}

function rewriteQuoted(folder: string, value: string) {
  const sheet = readFactSheet(folder);
  return saveFactSheet(folder, {
    expectedVersion: sheet.version,
    groups: sheet.groups.map(({ id, title }) => ({ id, title })),
    items: sheet.items.map((item) => ({
      id: item.id,
      groupId: item.groupId,
      label: item.label,
      value: item.id === QUOTED_ID ? value : item.value,
      valueStrategy: item.valueStrategy,
      sourceKind: item.sourceKind,
      sourceRef: item.sourceRef,
    })),
  });
}

function dependencyRows(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return db
      .prepare(
        "SELECT owner_type,owner_id,dep_type,dep_id,dep_version FROM dependency ORDER BY owner_id,dep_type,dep_id",
      )
      .all()
      .map((row) => ({
        ownerType: String(row.owner_type),
        ownerId: String(row.owner_id),
        depType: String(row.dep_type),
        depId: String(row.dep_id),
        depVersion: Number(row.dep_version),
      }));
  } finally {
    db.close();
  }
}

test("采用模型正文时记下它引用的事实，事实变化后该正文待复核", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    seedSheet(project.folder);

    const material = readSectionModelMaterial(project.folder, chapterId);
    if (material.status !== "ready") throw new Error("样本材料应可准备");
    expect(JSON.parse(material.materialJson).facts).toEqual([
      {
        id: "fact-1",
        groupTitle: "服务承诺",
        label: "响应时间",
        value: "接到通知后 2 小时内到场",
      },
      {
        id: "fact-2",
        groupTitle: "服务承诺",
        label: "内部备注",
        value: "仅供内部核对",
      },
    ]);
    expect(material.materialJson).not.toContain(QUOTED_ID);
    expect(material.factRefs).toEqual([
      { id: "fact-1", ref: { factId: QUOTED_ID, version: 1 } },
      { id: "fact-2", ref: { factId: OTHER_ID, version: 1 } },
    ]);

    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(reply("响应时间按已确认事实执行。", ["fact-1"]));
    const runner = new SectionModelRunner(project.config, send);
    const firstRunId = randomUUID();
    await expect(
      runner.generate(project.folder, chapterId, {
        runId: firstRunId,
        reviewKey: material.reviewKey,
        settingsRevision: project.settingsRevision,
      }),
    ).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });

    const adopted = adoptModelSectionCandidate(project.folder, chapterId, {
      candidateId: firstRunId,
      expectedBodyId: null,
    });
    // 只记正文实际引用的事实；未被引用的条目不成为本节的上游。
    expect(dependencyRows(project.folder)).toEqual([
      {
        ownerType: "section_adoption",
        ownerId: adopted.id,
        depType: "fact",
        depId: QUOTED_ID,
        depVersion: 1,
      },
    ]);
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      false,
    );

    expect(
      rewriteQuoted(project.folder, "接到通知后 4 小时内到场").status,
    ).toBe("saved");
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      true,
    );
    expect(runner.read(project.folder, chapterId).candidate?.needsReview).toBe(
      true,
    );
    expect(() =>
      adoptModelSectionCandidate(project.folder, chapterId, {
        candidateId: firstRunId,
        expectedBodyId: adopted.body.id,
      }),
    ).toThrow("事实已变化");
    expect(() =>
      saveSectionBodyEdit(project.folder, chapterId, {
        expectedBodyId: adopted.body.id,
        markdown: `${adopted.body.markdown}\n\n补充说明。`,
      }),
    ).toThrow("请先采用");

    // 人工重新确认事实不会替正文复核；重新生成并采用后才按新版本对齐。
    expect(
      confirmFactSheet(project.folder, {
        expectedVersion: readFactSheet(project.folder).version,
      }).status,
    ).toBe("confirmed");
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      true,
    );
    const refreshed = readSectionModelMaterial(project.folder, chapterId);
    if (refreshed.status !== "ready") throw new Error("重新确认后材料应可准备");
    expect(refreshed.factRefs).toEqual([
      { id: "fact-1", ref: { factId: QUOTED_ID, version: 2 } },
      { id: "fact-2", ref: { factId: OTHER_ID, version: 1 } },
    ]);
    const secondRunId = randomUUID();
    await expect(
      runner.generate(project.folder, chapterId, {
        runId: secondRunId,
        reviewKey: refreshed.reviewKey,
        settingsRevision: project.settingsRevision,
      }),
    ).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    const retaken = adoptModelSectionCandidate(project.folder, chapterId, {
      candidateId: secondRunId,
      expectedBodyId: adopted.body.id,
    });
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      false,
    );
    expect(
      dependencyRows(project.folder).filter(
        ({ ownerId }) => ownerId === retaken.id,
      ),
    ).toEqual([
      {
        ownerType: "section_adoption",
        ownerId: retaken.id,
        depType: "fact",
        depId: QUOTED_ID,
        depVersion: 2,
      },
    ]);
  } finally {
    project.cleanup();
  }
});

test("引用查看只列当前采用的正文，事实变化后标为待复核", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    seedSheet(project.folder);
    expect(readFactReferences(project.folder)).toEqual({});

    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(reply("响应时间按已确认事实执行。", ["fact-1"]));
    const runner = new SectionModelRunner(project.config, send);
    const generateAndAdopt = async (expectedBodyId: string | null) => {
      const material = readSectionModelMaterial(project.folder, chapterId);
      if (material.status !== "ready") throw new Error("样本材料应可准备");
      const runId = randomUUID();
      await expect(
        runner.generate(project.folder, chapterId, {
          runId,
          reviewKey: material.reviewKey,
          settingsRevision: project.settingsRevision,
        }),
      ).resolves.toMatchObject({
        status: "stored",
        run: { status: "completed" },
      });
      return adoptModelSectionCandidate(project.folder, chapterId, {
        candidateId: runId,
        expectedBodyId,
      });
    };

    const first = await generateAndAdopt(null);
    const [node] = readWritingOutline(project.folder).filter(
      ({ id }) => id === chapterId,
    );
    const reference = {
      chapterId,
      chapterLabel: `${node.number} ${node.title}`,
      needsReview: false,
    };
    // 只有被正文引用的事实才有引用列表，未引用的事实不出现。
    expect(readFactReferences(project.folder)).toEqual({
      [QUOTED_ID]: [reference],
    });

    // 再次采用后只留当前这一版正文的引用，更早的采用已不在正文里。
    await generateAndAdopt(first.body.id);
    expect(readFactReferences(project.folder)).toEqual({
      [QUOTED_ID]: [reference],
    });

    expect(
      rewriteQuoted(project.folder, "接到通知后 4 小时内到场").status,
    ).toBe("saved");
    expect(readFactReferences(project.folder)).toEqual({
      [QUOTED_ID]: [{ ...reference, needsReview: true }],
    });
  } finally {
    project.cleanup();
  }
});

test("核实 AI 补全值后，引用它的已采用正文待复核", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const saved = saveFactSheet(project.folder, {
      expectedVersion: 0,
      defaultStrategy: "placeholder",
      groups: [{ id: GROUP_ID, title: "服务承诺" }],
      items: [
        {
          id: QUOTED_ID,
          groupId: GROUP_ID,
          label: "响应时间",
          value: "接到通知后 2 小时内到场",
          valueStrategy: "inherit",
          sourceKind: "ai",
          sourceRef: { note: "AI 补全，待人工核对" },
        },
      ],
    });
    if (saved.status !== "saved") throw new Error("事实表应可保存");
    expect(
      confirmFactSheet(project.folder, {
        expectedVersion: saved.sheet.version,
      }).status,
    ).toBe("confirmed");

    expect(
      JSON.stringify(readSectionModelMaterial(project.folder, chapterId)),
    ).not.toContain("接到通知后 2 小时内到场");
    setLegacyVerification(project.folder, QUOTED_ID, true);
    const material = readSectionModelMaterial(project.folder, chapterId);
    if (material.status !== "ready") throw new Error("样本材料应可准备");
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(reply("响应时间按已确认事实执行。", ["fact-1"]));
    const runner = new SectionModelRunner(project.config, send);
    const runId = randomUUID();
    await expect(
      runner.generate(project.folder, chapterId, {
        runId,
        reviewKey: material.reviewKey,
        settingsRevision: project.settingsRevision,
      }),
    ).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    const adopted = adoptModelSectionCandidate(project.folder, chapterId, {
      candidateId: runId,
      expectedBodyId: null,
    });
    setLegacyVerification(project.folder, QUOTED_ID, false);
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      false,
    );

    expect(
      verifyFactItems(project.folder, {
        expectedVersion: readFactSheet(project.folder).version,
        itemIds: [QUOTED_ID],
      }).status,
    ).toBe("verified");
    expect(readSectionDraft(project.folder, chapterId).adoptedNeedsReview).toBe(
      true,
    );
    expect(runner.read(project.folder, chapterId).candidate?.needsReview).toBe(
      true,
    );
    expect(readFactReferences(project.folder)[QUOTED_ID][0].needsReview).toBe(
      true,
    );
    expect(() =>
      adoptModelSectionCandidate(project.folder, chapterId, {
        candidateId: runId,
        expectedBodyId: adopted.body.id,
      }),
    ).toThrow("事实已变化");
  } finally {
    project.cleanup();
  }
});
