import { expect, test } from "vitest";
import { initialOutlineRequest } from "@chengtou/contracts";
import { prepareOutlineBasis } from "./support/outline";
import {
  suggestInitialOutline,
  resolveProposal,
} from "../../apps/desktop/src/main/modules/outline/initial-outline";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/modules/outline/outline-draft";
import { technicalScores } from "../../apps/desktop/src/main/modules/outline/technical-scores";
import { readOutlineScoreMappings } from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";

test("AI 预览不写入，采纳原子保存，拒绝重复、遗漏和已变化的草稿", async () => {
  const basis = await prepareOutlineBasis();
  const { folder, version, confirmedAt, analysisRevision, candidates } = basis;
  try {
    const scores = technicalScores(folder).result!.items;
    const row = {
      candidate: null,
      title: "技术服务方案",
      reason: "集中响应",
      scores: scores.map((_, i) => "S" + (i + 1)),
    };
    for (const aliases of [[], [...row.scores, "S1"], ["S999"]]) {
      expect(() =>
        resolveProposal(
          { chapters: [{ ...row, scores: aliases }] },
          candidates,
          scores,
        ),
      ).toThrow();
    }
    const proposal = await suggestInitialOutline(
      folder,
      analysisRevision,
      {
        apiKey: "test-secret",
        baseUrl: "http://localhost",
        model: "test",
        jsonMode: true,
        timeoutMs: 10000,
      },
      async (_, messages) => {
        expect(JSON.stringify(messages)).not.toContain(scores[0].id);
        return {
          ok: true,
          content: JSON.stringify({ chapters: [row] }),
          elapsedMs: 1,
        };
      },
    );
    expect(readOutlineDraft(folder)).toBeNull();
    const request = initialOutlineRequest(
      proposal,
      version,
      confirmedAt,
      analysisRevision,
    );
    expect(() =>
      saveOutlineDraft(folder, {
        ...request,
        initialMappings: [
          ...request.initialMappings!,
          request.initialMappings![0],
        ],
      }),
    ).toThrow("映射无效");
    expect(readOutlineDraft(folder)).toBeNull();
    expect(saveOutlineDraft(folder, request).status).toBe("saved");
    expect(
      readOutlineScoreMappings(folder)?.items.map((i) => i.status),
    ).toEqual(scores.map(() => "mapped"));
    expect(() => saveOutlineDraft(folder, request)).toThrow("已有草稿");
  } finally {
    basis.cleanup();
  }
});

import {
  readOutlineSelection,
  confirmOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import { readWritingOutline } from "../../apps/desktop/src/main/modules/outline/writing-outline";
import {
  readSuboutline,
  confirmSuboutline,
} from "../../apps/desktop/src/main/modules/outline/suboutline";
import { suggestChapter } from "../../apps/desktop/src/main/modules/outline/suggest-chapter";
import {
  readServicePeriod,
  confirmServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import { readSectionWritingPlan } from "../../apps/desktop/src/main/modules/writing/section-plan";

test("分节方案随确认生效，写作计划继承要点、评分和字数，重新确认保留人工目录", async () => {
  const basis = await prepareOutlineBasis();
  const { folder, version, confirmedAt, analysisRevision } = basis;
  try {
    const scores = technicalScores(folder).result!.items;
    const aliases = scores.map((_, i) => "S" + (i + 1));
    const leaf = { title: "巡检安排", focus: "列出巡检频次", scores: aliases };
    const row = {
      candidate: null,
      title: "巡检方案",
      reason: "响应要求",
      note: "按点位编排",
      scores: aliases,
      sections: [
        { title: "现场组织", children: [leaf] },
        { ...leaf, title: "巡检记录", scores: ["S1"], focus: "说明记录归档" },
      ],
    };
    for (const bad of [
      { ...leaf, scores: [] },
      { ...leaf, scores: ["S999"] },
      { ...leaf, title: "技术响应 1" },
    ]) {
      expect(() =>
        resolveProposal(
          { chapters: [{ ...row, sections: [bad] }] },
          [],
          scores,
        ),
      ).toThrow();
    }
    const proposal = resolveProposal({ chapters: [row] }, [], scores);
    const request = initialOutlineRequest(
      proposal,
      version,
      confirmedAt,
      analysisRevision,
    );
    const chapter = request.chapters[0];
    chapter.targetWords = 2400;
    saveOutlineDraft(folder, request);
    expect(readSuboutline(folder, chapter.id).saved).toBeNull();
    const confirm = () =>
      confirmOutlineSelection(
        folder,
        readOutlineSelection(folder).review!.reviewKey,
      );
    const first = confirm();
    const saved = readSuboutline(folder, chapter.id).saved!;
    const tree = readWritingOutline(folder);
    expect(tree[2]).toMatchObject({
      depth: 3,
      targetWords: 1200,
      focus: leaf.focus,
    });
    expect(tree[3].scoreIds).toEqual([scores[0].id]);
    const period = readServicePeriod(folder).review;
    if (period.status !== "ready") throw new Error("缺少期限");
    confirmServicePeriod(folder, period.reviewKey);
    expect(readSectionWritingPlan(folder, tree[2].id).review).toMatchObject({
      suggestion: {
        targetWords: 1200,
        focus: expect.stringContaining(leaf.focus),
      },
    });
    const result = await suggestChapter(
      folder,
      chapter.id,
      first.id,
      saved.id,
      {
        apiKey: "test-secret",
        baseUrl: "http://localhost",
        model: "test",
        jsonMode: true,
        timeoutMs: 10000,
      },
      async () => ({
        ok: true,
        content: JSON.stringify({ chapters: [{ ...row, candidate: "T1" }] }),
        elapsedMs: 1,
      }),
    );
    expect(result[0].children[0].id).toBe(tree[2].id);
    expect(
      confirmSuboutline(folder, chapter.id, {
        outlineConfirmationId: first.id,
        expectedSnapshotId: saved.id,
        nodes: [{ title: "人工修改", children: [] }],
      }).status,
    ).toBe("saved");
    saveOutlineDraft(folder, {
      ...request,
      expectedVersion: 1,
      initialMappings: undefined,
      chapters: [{ ...chapter, title: "夜间巡检" }],
    });
    confirm();
    expect(readSuboutline(folder, chapter.id)).toMatchObject({
      needsReview: true,
      saved: { nodes: [{ title: "人工修改" }] },
    });
  } finally {
    basis.cleanup();
  }
});

test("完整投标保留格式章，独立技术标排除商务章，单章细化遵循已确认的模式", () => {
  const candidates = [
    { id: "a", title: "投标函" },
    { id: "b", title: "投标报价表" },
  ];
  const chapters = candidates.map((_, i) => ({
    candidate: "T" + (i + 1),
    reason: "原文规定",
    scores: [],
  }));
  expect(
    resolveProposal({ chapters }, candidates, [], "full").chapters.map(
      (c) => c.chapter.contentMode,
    ),
  ).toEqual(["template", "rule"]);
  expect(() =>
    resolveProposal({ chapters }, candidates, [], "technical"),
  ).toThrow();
  const single = {
    ...chapters[0],
    sections: [
      {
        title: "服务管理",
        children: [
          { title: "巡检流程", focus: "说明分工", scores: [], children: [] },
        ],
      },
    ],
  };
  expect(
    resolveProposal(
      { chapters: [single] },
      [{ id: "c", title: "服务承诺方案" }],
      [],
      "chapter",
    ).chapters[0].chapter.sections,
  ).toHaveLength(1);
});

test("整份目录确认保留节点编号，AI 重编可撤回，旧预览不能覆盖后续编辑", async () => {
  const basis = await prepareOutlineBasis();
  const { folder, version, confirmedAt, analysisRevision } = basis;
  try {
    const scores = technicalScores(folder).result!.items;
    const aliases = scores.map((_, i) => "S" + (i + 1));
    const row = {
      candidate: null,
      title: "巡检技术方案",
      scores: aliases,
      reason: "响应巡检",
      sections: [{ title: "巡检安排", focus: "说明频次", scores: aliases }],
    };
    const request = initialOutlineRequest(
      resolveProposal({ chapters: [row] }, [], scores),
      version,
      confirmedAt,
      analysisRevision,
    );
    const read = () => readOutlineSelection(folder, true);
    const confirm = () => {
      const state = read();
      return confirmOutlineSelection(
        folder,
        state.review!.reviewKey,
        state.workspace!.key,
      );
    };
    saveOutlineDraft(folder, request);
    confirm();
    const initial = readWritingOutline(folder)[1];
    const work = read().workspace!;
    work.chapters[0].sections![0].title = "人工调整";
    saveOutlineDraft(folder, {
      ...request,
      initialMappings: undefined,
      chapters: work.chapters,
      expectedVersion: 1,
    });
    expect(() =>
      confirmOutlineSelection(folder, read().review!.reviewKey, work.key),
    ).toThrow("目录已变化");
    confirm();
    expect(readWritingOutline(folder)[1]).toMatchObject({
      title: "人工调整",
      id: initial.id,
      needsReview: false,
    });
    const before = read().workspace!;
    const proposal = await suggestInitialOutline(
      folder,
      analysisRevision,
      {
        apiKey: "test-secret",
        baseUrl: "http://localhost",
        model: "test",
        jsonMode: true,
        timeoutMs: 10000,
      },
      async (_, messages) => {
        expect(messages[1].content).toContain("人工调整");
        expect(messages[1].content).toContain("细化夜间巡检");
        expect(messages[1].content).not.toContain(initial.id);
        return {
          ok: true,
          content: JSON.stringify({
            chapters: [{ ...row, title: "夜间巡检方案" }],
          }),
          elapsedMs: 1,
        };
      },
      { key: before.key, instruction: "细化夜间巡检" },
    );
    const replacement = {
      ...initialOutlineRequest(
        proposal,
        version,
        confirmedAt,
        analysisRevision,
      ),
      expectedVersion: before.version,
      replaceKey: before.key,
    };
    expect(saveOutlineDraft(folder, replacement).status).toBe("saved");
    expect(() => saveOutlineDraft(folder, replacement)).toThrow(
      "目录或评分已变化",
    );
    confirm();
    expect(readWritingOutline(folder)[0].title).toBe("夜间巡检方案");
    const next = read().workspace!;
    expect(next.backup?.titles).toEqual(["巡检技术方案"]);
    saveOutlineDraft(folder, {
      ...request,
      restoreBackup: true,
      replaceKey: next.key,
      expectedVersion: next.version,
    });
    confirm();
    expect(readWritingOutline(folder)[1]).toMatchObject({
      title: "人工调整",
      id: initial.id,
      needsReview: false,
    });
    expect(read().review!.blockingScoreIds).toEqual([]);

    // 同一章的小节被整批替换后，恢复必须找回原节点和它的正文关联。
    const current = read().workspace!;
    saveOutlineDraft(folder, {
      ...request,
      initialMappings: undefined,
      replaceKey: current.key,
      expectedVersion: current.version,
      chapters: [
        {
          ...current.chapters[0],
          sections: [{ title: "重新拆分", children: [] }],
        },
      ],
    });
    confirm();
    expect(readWritingOutline(folder)[1].id).not.toBe(initial.id);
    const updated = read().workspace!;
    saveOutlineDraft(folder, {
      ...request,
      restoreBackup: true,
      replaceKey: updated.key,
      expectedVersion: updated.version,
    });
    confirm();
    expect(readWritingOutline(folder)[1]).toMatchObject({
      id: initial.id,
      title: "人工调整",
    });
  } finally {
    basis.cleanup();
  }
});
