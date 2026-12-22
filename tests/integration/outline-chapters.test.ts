import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import {
  readOutlineSelection,
  confirmOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import { readSectionWritingPlan } from "../../apps/desktop/src/main/modules/writing/section-plan";
import { readSectionGenerationInput } from "../../apps/desktop/src/main/modules/writing/section-generation-input";
import { expect, test } from "vitest";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { prepareOutlineBasis } from "./support/outline";

test("改名、手工新增和调序都按提交落库，ID 与出处按章节区分", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const [first, second] = basis.candidates;
    const request = {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters: [
        {
          id: second.id,
          title: second.title,
          contentMode: "ai" as const,
          attribute: "general" as const,
        },
        {
          id: first.id,
          title: "巡检方案（改名）",
          contentMode: "ai" as const,
          attribute: "general" as const,
          note: "突出夜间作业",
        },
        {
          id: "manual:9c1f5a6e-0000-4000-8000-000000000001",
          title: "服务承诺",
          contentMode: "manual" as const,
          attribute: "business" as const,
        },
      ],
    };
    const saved = saveOutlineDraft(basis.folder, request);
    if (saved.status !== "saved") throw new Error("应保存成功");
    expect(saved.draft.chapters.map(({ id, title }) => [id, title])).toEqual([
      [second.id, second.title],
      [first.id, "巡检方案（改名）"],
      ["manual:9c1f5a6e-0000-4000-8000-000000000001", "服务承诺"],
    ]);
    // 改名不动 ID，出处仍指向原文；手工章节没有出处，写作要求随章节保存。
    expect(saved.draft.chapters[1]).toMatchObject({
      id: first.id,
      note: "突出夜间作业",
      source: first.source,
    });
    expect(saved.draft.chapters[2]).toMatchObject({ contentMode: "manual" });
    expect(saved.draft.chapters[2].source).toBeUndefined();
    expect(readOutlineDraft(basis.folder)?.chapters).toEqual(
      saved.draft.chapters,
    );
  } finally {
    basis.cleanup();
  }
});

test("属性与内容模式的非法组合被拒绝", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const [first] = basis.candidates;
    expect(() =>
      saveOutlineDraft(basis.folder, {
        scopeVersion: basis.version,
        analysisConfirmedAt: basis.confirmedAt,
        analysisRevision: basis.analysisRevision,
        expectedVersion: 0,
        chapters: [
          {
            id: first.id,
            title: first.title,
            contentMode: "ai",
            attribute: "pricing",
          },
        ],
      }),
    ).toThrow("不支持");
    expect(readOutlineDraft(basis.folder)).toBeNull();
  } finally {
    basis.cleanup();
  }
});

test("技术评分只能挂到技术或通用属性的章节", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const [first, second] = basis.candidates;
    saveOutlineDraft(basis.folder, {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters: [
        {
          id: first.id,
          title: first.title,
          contentMode: "template",
          attribute: "business",
        },
        {
          id: second.id,
          title: second.title,
          contentMode: "ai",
          attribute: "technical",
        },
      ],
    });
    const mappings = readOutlineScoreMappings(basis.folder)!;
    const scoreId = mappings.items[0].scoreId;
    expect(() =>
      saveOutlineScoreMapping(basis.folder, {
        basisKey: mappings.basisKey,
        scoreId,
        decision: { kind: "chapter", chapterId: first.id },
      }),
    ).toThrow("属性");
    saveOutlineScoreMapping(basis.folder, {
      basisKey: mappings.basisKey,
      scoreId,
      decision: { kind: "chapter", chapterId: second.id },
    });
    expect(readOutlineScoreMappings(basis.folder)?.items[0]).toMatchObject({
      decision: { kind: "chapter", chapterId: second.id },
      status: "mapped",
    });
  } finally {
    basis.cleanup();
  }
});

test("响应表默认制表并标出缺证，普通方案保留段落建议", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const { folder, candidates } = basis;
    const chapters = candidates.slice(0, 2).map(({ id }, i) => ({
      id,
      title: i ? "服务方案" : "技术偏离表（如有）",
      attribute: "technical" as const,
      contentMode: "ai" as const,
    }));
    saveOutlineDraft(folder, {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters,
    });
    const mappings = readOutlineScoreMappings(folder)!;
    for (const { scoreId } of mappings.items)
      saveOutlineScoreMapping(folder, {
        basisKey: mappings.basisKey,
        scoreId,
        decision: { kind: "chapter", chapterId: chapters[0].id },
      });
    confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    const period = readServicePeriod(folder).review;
    if (period.status !== "ready") throw new Error("缺少期限");
    confirmServicePeriod(folder, period.reviewKey);
    const plans = chapters.map(
      ({ id }) => readSectionWritingPlan(folder, id).review,
    );
    expect(plans[0]).toMatchObject({
      status: "ready",
      suggestion: {
        wantsTable: true,
        focus: expect.stringContaining("【待填写】"),
      },
    });
    expect(plans[1]).toMatchObject({
      status: "ready",
      suggestion: { wantsTable: false },
    });
  } finally {
    basis.cleanup();
  }
});

test("属性改变后保留原映射提示但不再视为覆盖，非 AI 模式不准备模型材料", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const {
      folder,
      candidates: [first],
    } = basis;
    const chapter = {
      id: first.id,
      title: first.title,
      attribute: "technical" as const,
      contentMode: "manual" as const,
      note: "逐项列出检查频次",
    };
    const request = {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters: [chapter],
    };
    saveOutlineDraft(folder, request);
    const mappings = readOutlineScoreMappings(folder)!;
    const mapping = {
      basisKey: mappings.basisKey,
      scoreId: mappings.items[0].scoreId,
      decision: { kind: "chapter" as const, chapterId: first.id },
    };
    saveOutlineScoreMapping(folder, mapping);
    confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    const period = readServicePeriod(folder).review;
    if (period.status !== "ready") throw new Error("缺少期限");
    confirmServicePeriod(folder, period.reviewKey);
    const plan = readSectionWritingPlan(folder, first.id);
    if (plan.review.status !== "ready") throw new Error("缺少计划");
    expect(plan.review.suggestion.focus).toContain(chapter.note);
    expect(readSectionGenerationInput(folder, first.id).status).toBe(
      "non_ai_chapter",
    );
    saveOutlineDraft(folder, {
      ...request,
      expectedVersion: 1,
      chapters: [{ ...chapter, attribute: "business" }],
    });
    const updated = readOutlineSelection(folder);
    expect(updated.needsReview).toBe(true);
    expect(updated.review?.blockingScoreIds).toEqual([mapping.scoreId]);
    expect(() => saveOutlineScoreMapping(folder, mapping)).toThrow("已变化");
    expect(() =>
      confirmOutlineSelection(folder, updated.review!.reviewKey),
    ).toThrow("未覆盖");
  } finally {
    basis.cleanup();
  }
});

test("旧草稿和旧确认一起读取时不会仅因补齐默认属性导致待复核", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const {
      folder,
      candidates: [chapter],
    } = basis;
    saveOutlineDraft(folder, {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters: [
        {
          id: chapter.id,
          title: chapter.title,
          attribute: "technical",
          contentMode: "ai",
        },
      ],
    });
    const mappings = readOutlineScoreMappings(folder)!;
    saveOutlineScoreMapping(folder, {
      basisKey: mappings.basisKey,
      scoreId: mappings.items[0].scoreId,
      decision: { kind: "chapter", chapterId: chapter.id },
    });
    const confirmation = confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.prepare("UPDATE outline_draft SET chapters_json=?").run(
        JSON.stringify([chapter]),
      );
      db.prepare(
        "UPDATE outline_confirmation SET snapshot_json=?,review_key='legacy'",
      ).run(JSON.stringify({ ...confirmation.snapshot, chapters: [chapter] }));
    } finally {
      db.close();
    }
    expect(readOutlineSelection(folder).needsReview).toBe(false);
    expect(
      confirmOutlineSelection(
        folder,
        readOutlineSelection(folder).review!.reviewKey,
      ).id,
    ).toBe(confirmation.id);
  } finally {
    basis.cleanup();
  }
});
