import { expect, test } from "vitest";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/outline-score-mapping";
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
