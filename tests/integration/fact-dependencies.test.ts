import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import { runAnalysis } from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { adoptFactDraft } from "../../apps/desktop/src/main/modules/facts/fact-draft-adopt";
import { FactDraftRunner } from "../../apps/desktop/src/main/modules/facts/fact-draft-runner";
import {
  confirmFactSheet,
  readFactSheet,
  saveFactSheet,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import { extractTechnicalScores } from "../../apps/desktop/src/main/modules/outline/technical-scores";
import { previewRange } from "../../apps/desktop/src/main/modules/project/working-range";
import { prepareWritingProject } from "./support/writing-project";

const MANUAL_ID = "f-manual";
const DRAFTED_LABEL = "响应时间";

function seedSheet(folder: string) {
  return saveFactSheet(folder, {
    expectedVersion: 0,
    defaultStrategy: "placeholder",
    groups: [{ id: "g-service", title: "服务承诺" }],
    items: [
      {
        id: MANUAL_ID,
        groupId: "g-service",
        label: "人工条目",
        value: "由人工填写",
        valueStrategy: "inherit",
        sourceKind: "user",
        sourceRef: { note: "人工录入" },
      },
    ],
  });
}

function draftReply() {
  return {
    ok: true as const,
    content: JSON.stringify({
      groups: [
        {
          title: "服务承诺",
          items: [
            {
              label: DRAFTED_LABEL,
              category: "service",
              value: "接到通知后 2 小时内到场",
              sourceKind: "tender",
              sourceNote: "服务要求条款给出响应时间。",
              hardRequirement: false,
            },
          ],
        },
      ],
    }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

async function adoptOneDraft(project: {
  folder: string;
  config: ConstructorParameters<typeof FactDraftRunner>[0];
  settingsRevision: string;
}) {
  const runner = new FactDraftRunner(
    project.config,
    vi.fn<typeof completeText>().mockResolvedValue(draftReply()),
  );
  const basisKey = runner.read(project.folder).basisKey!;
  await runner.run(project.folder, {
    runId: randomUUID(),
    reviewKey: basisKey,
    settingsRevision: project.settingsRevision,
  });
  const { runId } = runner.read(project.folder).draft!;
  return adoptFactDraft(project.folder, {
    runId,
    expectedVersion: readFactSheet(project.folder).version,
  });
}

/** 重新解析技术评分，解析版本随之递增。 */
function rerunScores(folder: string) {
  const scopeVersion = previewRange(folder).version!;
  runAnalysis(folder, "techRequirements", scopeVersion, (copy) => {
    const scores = extractTechnicalScores(copy);
    return {
      ...scores,
      items: scores.items.map((item) => ({
        ...item,
        criterion: item.criterion + "（复核）",
      })),
    };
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

test("采用候选的条目记下解析版本，解析变化即待复核，确认后重新对齐", async () => {
  const project = await prepareWritingProject();
  try {
    expect(seedSheet(project.folder).status).toBe("saved");
    expect(await adoptOneDraft(project)).toMatchObject({
      status: "adopted",
      added: 1,
    });

    const drafted = readFactSheet(project.folder).items.find(
      ({ label }) => label === DRAFTED_LABEL,
    )!;
    const rows = dependencyRows(project.folder);
    expect([...new Set(rows.map(({ ownerId }) => ownerId))]).toEqual([
      drafted.id,
    ]);
    expect(rows.map(({ depType, depId }) => `${depType}:${depId}`)).toEqual([
      "analysis:deliveryAndServiceRequirements",
      "analysis:projectInfo",
      "analysis:projectOverview",
      "analysis:responseFileRequirements",
      "analysis:techRequirements",
    ]);
    expect(rows.every(({ depVersion }) => depVersion === 1)).toBe(true);
    expect(readFactSheet(project.folder).needsReview).toBe(false);

    rerunScores(project.folder);
    const stale = readFactSheet(project.folder);
    expect(stale.items.find(({ id }) => id === drafted.id)!.status).toBe(
      "stale",
    );
    // 人工条目没有记录起草依据，不随解析变化。
    expect(stale.items.find(({ id }) => id === MANUAL_ID)!.status).toBe(
      "draft",
    );
    expect(stale.needsReview).toBe(true);

    expect(
      confirmFactSheet(project.folder, { expectedVersion: stale.version }),
    ).toMatchObject({ status: "confirmed" });
    const confirmed = readFactSheet(project.folder);
    expect(confirmed.items.map(({ status }) => status)).toEqual([
      "confirmed",
      "confirmed",
    ]);
    expect(confirmed.needsReview).toBe(false);
    expect(
      dependencyRows(project.folder).map(({ depId, depVersion }) => [
        depId,
        depVersion,
      ]),
    ).toEqual([
      ["deliveryAndServiceRequirements", 1],
      ["projectInfo", 1],
      ["projectOverview", 1],
      ["responseFileRequirements", 1],
      ["techRequirements", 2],
    ]);
  } finally {
    project.cleanup();
  }
});

test("上游解析不可用时确认即解除该条依赖", async () => {
  const project = await prepareWritingProject();
  try {
    seedSheet(project.folder);
    expect(await adoptOneDraft(project)).toMatchObject({ status: "adopted" });
    const drafted = readFactSheet(project.folder).items.find(
      ({ label }) => label === DRAFTED_LABEL,
    )!;

    const scopeVersion = previewRange(project.folder).version!;
    runAnalysis(project.folder, "techRequirements", scopeVersion, () => {
      throw new Error("解析失败");
    });
    expect(
      readFactSheet(project.folder).items.find(({ id }) => id === drafted.id)!
        .status,
    ).toBe("stale");

    expect(
      confirmFactSheet(project.folder, {
        expectedVersion: readFactSheet(project.folder).version,
      }),
    ).toMatchObject({ status: "confirmed" });
    const confirmed = readFactSheet(project.folder);
    expect(confirmed.items.map(({ status }) => status)).toEqual([
      "confirmed",
      "confirmed",
    ]);
    expect(confirmed.needsReview).toBe(false);
    expect(
      dependencyRows(project.folder).map(({ depId }) => depId),
    ).not.toContain("techRequirements");
  } finally {
    project.cleanup();
  }
});

test("删除条目时一并清掉它的依赖记录", async () => {
  const project = await prepareWritingProject();
  try {
    seedSheet(project.folder);
    expect(await adoptOneDraft(project)).toMatchObject({ status: "adopted" });
    const sheet = readFactSheet(project.folder);
    const drafted = sheet.items.find(({ label }) => label === DRAFTED_LABEL)!;
    expect(dependencyRows(project.folder)).not.toEqual([]);

    expect(
      saveFactSheet(project.folder, {
        expectedVersion: sheet.version,
        groups: sheet.groups.map(({ id, title }) => ({ id, title })),
        items: sheet.items
          .filter(({ id }) => id !== drafted.id)
          .map((item) => ({
            id: item.id,
            groupId: item.groupId,
            label: item.label,
            value: item.value,
            valueStrategy: item.valueStrategy,
            sourceKind: item.sourceKind,
            sourceRef: item.sourceRef,
          })),
      }).status,
    ).toBe("saved");
    expect(readFactSheet(project.folder).items.map(({ id }) => id)).toEqual([
      MANUAL_ID,
    ]);
    expect(dependencyRows(project.folder)).toEqual([]);
  } finally {
    project.cleanup();
  }
});
