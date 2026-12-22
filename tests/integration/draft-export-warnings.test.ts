import { setLegacyVerification } from "./support/legacy-fact";
import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import {
  freezeDraftExport,
  previewDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import { publishDraftExport } from "../../apps/desktop/src/main/modules/export/draft-export-file";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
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
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import { BUSINESS_RULE_TABLE_UNAVAILABLE } from "../../apps/desktop/src/main/modules/business/business-rule-tables";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { prepareWritingProject, reply } from "./support/writing-project";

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
        kind: "figure_placeholder",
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

test.each(["ai", "模拟资料", "登记原件"] as const)(
  "预检按实际引用阻止未核实事实进入定稿（%s）",
  async (kind) => {
    const project = await prepareWritingProject();
    try {
      const [quoted, other] = project.chapters;
      const saved = saveFactSheet(project.folder, {
        expectedVersion: 0,
        defaultStrategy: "placeholder",
        groups: [{ id: "g-service", title: "服务承诺" }],
        items: [
          {
            id: "f-quoted",
            groupId: "g-service",
            label: "响应时间",
            value:
              kind === "ai"
                ? "接到通知后 2 小时内到场"
                : kind === "模拟资料"
                  ? "【待复核】（模拟）2 小时"
                  : "服务证明【待复核：核对原件】",
            valueStrategy: "inherit",
            sourceKind: kind === "ai" ? "ai" : "user",
            sourceRef: { note: "AI 补全，待人工核对" },
          },
          {
            id: "f-unquoted",
            groupId: "g-service",
            label: "内部备注",
            value: "仅供内部核对",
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

      // 一节采用引用了补全值的模型正文，另一节采用不引用事实的本地候选。
      if (kind === "ai")
        setLegacyVerification(project.folder, "f-quoted", true);
      const material = readSectionModelMaterial(project.folder, quoted);
      if (material.status !== "ready") throw new Error("样本材料应可准备");
      const runner = new SectionModelRunner(
        project.config,
        vi
          .fn<typeof completeText>()
          .mockResolvedValue(reply("响应时间按已确认事实执行。", ["fact-1"])),
      );
      const runId = randomUUID();
      await expect(
        runner.generate(project.folder, quoted, {
          runId,
          reviewKey: material.reviewKey,
          settingsRevision: project.settingsRevision,
        }),
      ).resolves.toMatchObject({ status: "stored" });
      adoptModelSectionCandidate(project.folder, quoted, {
        candidateId: runId,
        expectedBodyId: null,
      });
      if (kind === "ai")
        setLegacyVerification(project.folder, "f-quoted", false);
      const localReview = readSectionDraft(project.folder, other).review;
      if (localReview.status !== "ready") throw new Error("样本小节应可起草");
      adoptSectionCandidate(
        project.folder,
        other,
        generateSectionCandidate(project.folder, other, localReview.basisKey)
          .id,
        null,
      );

      const [node] = readWritingOutline(project.folder).filter(
        ({ id }) => id === quoted,
      );
      const warned = previewDraftExport(project.folder);
      if (warned.status !== "ready") throw new Error("采用后应可导出");
      // 只有正文实际引用的补全值进入问题清单，未被引用的条目不影响本次导出。
      expect(warned.warnings).toEqual([
        {
          kind: "unverified_fact",
          factId: "f-quoted",
          label: "响应时间",
          chapters: [node.title],
        },
      ]);

      await publishDraftExport(project.folder, warned.reviewKey);
      await expect(
        publishDraftExport(project.folder, warned.reviewKey, { mode: "final" }),
      ).rejects.toThrow("事实「响应时间」未核实");

      if (kind !== "ai") {
        const body = readSectionDraft(project.folder, quoted).adopted?.body
          .markdown;
        if (kind === "模拟资料") expect(body).toContain("本节引用模拟资料");
        else expect(body).not.toContain("本节引用模拟资料");
        return;
      }
      expect(
        verifyFactItems(project.folder, {
          expectedVersion: readFactSheet(project.folder).version,
          itemIds: ["f-quoted"],
        }).status,
      ).toBe("verified");
      // 核实后该节正文转为待复核并按占位导出，补全值不再列为问题。
      const afterVerify = previewDraftExport(project.folder);
      if (afterVerify.status !== "ready") throw new Error("另一节仍可导出");
      expect(afterVerify.warnings).toEqual([]);
    } finally {
      project.cleanup();
    }
  },
);

test("独立商务标无技术目录时预检提醒人工核对商务表格，不要求编制规则表", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const review = readSectionDraft(project.folder, a).review;
    if (review.status !== "ready") throw new Error("样本小节应可起草");
    adoptSectionCandidate(
      project.folder,
      a,
      generateSectionCandidate(project.folder, a, review.basisKey).id,
      null,
    );
    const store = new ProjectStore(project.root);
    store.switchMode(project.id, "business");
    const business = previewDraftExport(project.folder);
    if (business.status !== "ready") throw new Error("采用后应可导出");
    expect(
      business.warnings.some(
        (warning) =>
          warning.kind === "rule_table" &&
          warning.message.includes("尚未编制规则表"),
      ),
    ).toBe(false);
    expect(business.warnings).toContainEqual({
      kind: "rule_table",
      message: BUSINESS_RULE_TABLE_UNAVAILABLE,
    });

    store.switchMode(project.id, "full");
    const full = previewDraftExport(project.folder);
    if (full.status !== "ready") throw new Error("完整标应可导出");
    expect(full.warnings).toContainEqual({
      kind: "rule_table",
      message: "尚未编制规则表（评分索引 / 偏离表）。",
    });
  } finally {
    project.cleanup();
  }
});
