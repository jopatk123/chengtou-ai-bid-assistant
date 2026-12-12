import type { SectionWritingContext, WorkingCopy } from "@chengtou/contracts";
import { expect, test } from "vitest";
import { collectSectionSourceExcerpts } from "../../apps/desktop/src/main/modules/writing/section-source-excerpts";

const ref = {
  fileId: "doc",
  generation: 2,
  ordinal: 5,
  row: 2,
  label: "合成出处",
};
const factRef = { ...ref, ordinal: 6, row: 1 };
const score = {
  id: "a",
  name: "测试评分",
  points: 12,
  criterion: "人工核对值",
  source: ref,
};
const evidence: Extract<SectionWritingContext, { status: "ready" }> = {
  status: "ready",
  basisKey: "basis",
  chapter: { id: "chapter", title: "示例章节" },
  versions: {
    scope: 1,
    analysis: "analysis",
    outlineConfirmation: "outline",
    servicePeriodConfirmation: "fact",
    technicalScores: 1,
    servicePeriodAnalysis: 1,
  },
  servicePeriod: { value: "人工核对期限", source: factRef },
  scores: [score, { ...score, id: "same" }],
};

function copy(text = "仅摘录本项标准"): WorkingCopy {
  return {
    scopeId: "scope",
    name: "合成范围",
    revision: "revision",
    addendumDecisions: [],
    files: [
      {
        id: "doc",
        name: "合成原件",
        generation: 2,
        blocks: [
          {
            ordinal: 5,
            kind: "table",
            text: "聚合全文不使用",
            rows: [
              ["评分项", "评分标准", "备注"],
              ["示例", text, "同一行的无关备注"],
              ["其他章节", "不应引用下一行", "不应返回"],
            ],
          },
          {
            ordinal: 6,
            kind: "table",
            text: "聚合全文不使用",
            rows: [
              ["服务期限", "自开工起十二个月", "交付要求", "另有无关字段"],
              ["服务期限", "无关行"],
            ],
          },
        ],
      },
    ],
  };
}

test("只取指定单元格和服务期限，并按出处去重", () => {
  expect(collectSectionSourceExcerpts(copy(), evidence)).toEqual({
    status: "ready",
    excerpts: [
      {
        kind: "service_period",
        source: factRef,
        text: "自开工起十二个月",
        truncated: false,
      },
      {
        kind: "technical_criterion",
        source: ref,
        text: "仅摘录本项标准",
        truncated: false,
      },
    ],
  });
});
test("旧代次、越界或没有确切表格行的出处不输出部分输入", () => {
  for (const patch of [
    { generation: 1 },
    { ordinal: 7 },
    { row: 4 },
    { row: undefined },
  ]) {
    expect(
      collectSectionSourceExcerpts(copy(), {
        ...evidence,
        scores: [{ ...score, source: { ...ref, ...patch } }],
      }),
    ).toEqual({ status: "source_excerpt_unavailable" });
  }
});
test("只取正文中明确标注的服务期限", () => {
  const doc = copy();
  doc.files[0].blocks[1] = {
    ordinal: 6,
    kind: "paragraph",
    text: "备注：其他文字\n服务期：自通知之日起十二个月\n不要包含这段内容",
  };
  const source = { ...factRef, row: undefined };
  expect(
    collectSectionSourceExcerpts(doc, {
      ...evidence,
      servicePeriod: { ...evidence.servicePeriod, source },
      scores: [],
    }),
  ).toEqual({
    status: "ready",
    excerpts: [
      {
        kind: "service_period",
        source,
        text: "自通知之日起十二个月",
        truncated: false,
      },
    ],
  });
});
test("单条在字符边界截断，累计上限不输出部分材料", () => {
  const text = "𠮷".repeat(1201);
  const doc = copy(text);
  expect(collectSectionSourceExcerpts(doc, evidence)).toMatchObject({
    status: "ready",
    excerpts: [
      { truncated: false },
      { text: "𠮷".repeat(1200), truncated: true },
    ],
  });
  const base = doc.files[0].blocks[0];
  const scores = Array.from({ length: 11 }, (_, index) => {
    const ordinal = 20 + index;
    doc.files[0].blocks.push({ ...base, ordinal });
    return { ...score, id: String(index), source: { ...ref, ordinal } };
  });
  expect(collectSectionSourceExcerpts(doc, { ...evidence, scores })).toEqual({
    status: "source_excerpt_limit",
  });
});

test("真实表头、合并标题行和带编号服务时间可沿原出处摘录", () => {
  const doc = copy();
  doc.files[0].blocks[0].rows = [
    ["技术评分表"],
    ["评标项目", "评标分值", "评标方法描述"],
    ["方案", "5", "得分细则"],
  ];
  doc.files[0].blocks[1] = {
    ordinal: 6,
    kind: "paragraph",
    text: "1.服务时间：验收后3年",
  };
  expect(
    collectSectionSourceExcerpts(doc, {
      ...evidence,
      servicePeriod: {
        value: "验收后3年",
        source: { ...factRef, row: undefined },
      },
      scores: [{ ...score, source: { ...ref, row: 3 } }],
    }),
  ).toMatchObject({
    status: "ready",
    excerpts: [{ text: "验收后3年" }, { text: "得分细则" }],
  });
});
