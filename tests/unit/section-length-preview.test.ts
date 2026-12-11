import { expect, test } from "vitest";
import {
  lengthTargetWords,
  type SectionLengthMaterial,
} from "../../apps/desktop/src/main/modules/writing/section-length-material";
import {
  checkSectionLengthReply,
  prepareSectionLengthPreview,
} from "../../apps/desktop/src/main/modules/writing/section-length-preview";

type Ready = Extract<SectionLengthMaterial, { status: "ready" }>;

const source = {
  fileId: "local-file-id",
  generation: 1,
  ordinal: 2,
  label: "不对外公开的文件名",
};

function material(
  overrides: {
    direction?: "expand" | "compress";
    currentBody?: string;
    currentWords?: number;
    hasTable?: boolean;
  } = {},
): Ready {
  const data = {
    version: "section-length-material:v1" as const,
    chapterTitle: "巡检方案",
    plan: { focus: "突出可核对的实施步骤", targetWords: 400 },
    direction: overrides.direction ?? ("expand" as const),
    targetWords: 20,
    currentWords: overrides.currentWords ?? 9,
    currentBody: overrides.currentBody ?? "服务期限为十二个月。",
    servicePeriod: { value: "12 个月", sourceId: "source-1" },
    criteria: [],
    facts: [
      {
        id: "fact-1",
        groupTitle: "服务承诺",
        label: "响应时间",
        value: "接到通知后 2 小时内到场",
      },
    ],
    excerpts: [
      {
        id: "source-1",
        kind: "service_period" as const,
        text: "12 个月",
        truncated: false,
      },
    ],
  };
  const materialJson = JSON.stringify(data);
  return {
    status: "ready",
    inputKey: "input-one",
    reviewKey: "review-one",
    materialJson,
    data,
    materialBytes: Buffer.byteLength(materialJson, "utf8"),
    sources: [{ id: "source-1", source }],
    factRefs: [{ id: "fact-1", ref: { factId: "local-fact-id", version: 3 } }],
    hasTable: overrides.hasTable ?? false,
    planId: "local-plan-id",
  };
}

function preview(overrides: Parameters<typeof material>[0] = {}) {
  const prepared = prepareSectionLengthPreview(material(overrides));
  if (prepared.status !== "ready") throw new Error("样本应可准备预览");
  return prepared;
}

function reply(body: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "markdown",
    body,
    citationIds: ["source-1"],
    factIds: [],
    ...extra,
  });
}

test("目标字数按方向确定：计划字数同向时用计划字数，否则按四分之一增减", () => {
  expect(lengthTargetWords("expand", 100, 400)).toBe(400);
  expect(lengthTargetWords("expand", 400, 400)).toBe(500);
  expect(lengthTargetWords("expand", 400, 0)).toBe(500);
  expect(lengthTargetWords("compress", 400, 200)).toBe(200);
  expect(lengthTargetWords("compress", 400, 400)).toBe(300);
  expect(lengthTargetWords("compress", 400, 0)).toBe(300);
  expect(lengthTargetWords("compress", 2, 0)).toBe(1);
  // 只剩一个字时压缩不出更短的正文，目标与当前相同，由材料准备阻断。
  expect(lengthTargetWords("compress", 1, 0)).toBe(1);
});

test("预览只发送材料本身，本机出处与事实条目编号不进入请求", () => {
  const prepared = preview();
  expect(prepared.messages).toHaveLength(2);
  expect(prepared.messages[1].content).toBe(material().materialJson);
  expect(prepared.requestJson).not.toMatch(/local-|不对外公开/);
  expect(prepared.requestKey).toMatch(/^[a-f0-9]{64}$/);
  expect(prepared.currentWords).toBe(9);
  expect(prepared.direction).toBe("expand");
  // 材料或依据变化后指纹随之变化。
  expect(
    preview({ currentBody: "服务期限为十二个月，按月复核。" }).requestKey,
  ).not.toBe(prepared.requestKey);
  expect(
    prepareSectionLengthPreview({ status: "blocked", reason: "body_required" }),
  ).toEqual({ status: "blocked", reason: "body_required" });
});

test("回复须按方向改变字数，表格有无须与当前正文一致", () => {
  const expand = preview();
  const longer = checkSectionLengthReply(
    "chapter-1",
    expand,
    reply("服务期限为十二个月，按月复核并留存记录。"),
  );
  expect(longer).toMatchObject({ status: "ready" });
  if (longer.status !== "ready") throw new Error("应通过校验");
  expect(longer.words).toBeGreaterThan(expand.currentWords);
  expect(longer.citations).toEqual([{ id: "source-1", source }]);
  expect(longer.facts).toEqual([]);
  expect(longer.html).toContain("按月复核并留存记录");

  // 扩写却变短：字数没有按要求变化。
  expect(
    checkSectionLengthReply("chapter-1", expand, reply("服务期限十二个月。")),
  ).toEqual({ status: "invalid_output", reason: "length_direction" });

  const compress = preview({ direction: "compress" });
  expect(
    checkSectionLengthReply(
      "chapter-1",
      compress,
      reply("服务期限为十二个月，按月复核并留存记录。"),
    ),
  ).toEqual({ status: "invalid_output", reason: "length_direction" });
  expect(
    checkSectionLengthReply("chapter-1", compress, reply("服务期限十二个月。")),
  ).toMatchObject({ status: "ready" });

  // 当前正文没有表格，候选不得新增表格；当前正文有表格时不得删表。
  const table = [
    "服务期限为十二个月，按月复核并留存记录。",
    "",
    "表：巡检与复核记录",
    "| 环节 | 记录内容 |",
    "| --- | --- |",
    "| 巡检 | 记录巡检结果 |",
  ].join("\n");
  expect(checkSectionLengthReply("chapter-1", expand, reply(table))).toEqual({
    status: "invalid_output",
    reason: "table_changed",
  });
  expect(
    checkSectionLengthReply(
      "chapter-1",
      preview({ hasTable: true }),
      reply(table),
    ),
  ).toMatchObject({ status: "ready" });
  expect(
    checkSectionLengthReply(
      "chapter-1",
      preview({ hasTable: true }),
      reply("服务期限为十二个月，按月复核并留存记录。"),
    ),
  ).toEqual({ status: "invalid_output", reason: "table_changed" });
});

test("形状、出处、事实编号和标记不合规的回复整份作废", () => {
  const prepared = preview();
  for (const [content, reason] of [
    ["不是 JSON", "schema"],
    [reply("服务期限为十二个月，按月复核并留存记录。", { extra: 1 }), "schema"],
    [
      reply("服务期限为十二个月，按月复核并留存记录。", {
        citationIds: ["source-9"],
      }),
      "citation",
    ],
    [
      reply("服务期限为十二个月，按月复核并留存记录。", {
        factIds: ["fact-9"],
      }),
      "fact",
    ],
  ] as const) {
    expect(checkSectionLengthReply("chapter-1", prepared, content)).toEqual({
      status: "invalid_output",
      reason,
    });
  }
  expect(
    checkSectionLengthReply(
      "chapter-1",
      prepared,
      reply("已读取服务期限为十二个月，按月复核。\n\n# 标题另在目录"),
    ),
  ).toEqual({ status: "invalid_output", reason: "markup", line: 3 });
  expect(
    checkSectionLengthReply("chapter-1", prepared, reply("中".repeat(300_000))),
  ).toEqual({ status: "invalid_output", reason: "size" });
});
