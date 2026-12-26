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
test("PDF 段落出处没有评分表时，使用已确认的工期和评分标准原文", () => {
  const periodSource = { ...factRef, row: undefined };
  const scoreSource = { ...ref, row: 3 };
  const doc: WorkingCopy = {
    ...copy(),
    files: [
      {
        id: "doc",
        name: "招标文件",
        generation: 2,
        blocks: [
          {
            ordinal: 5,
            kind: "heading",
            text: "技术文件评分标准表 施工组织设计",
          },
          {
            ordinal: 6,
            kind: "paragraph",
            text: "工期要求：总工期为768个日历天",
          },
        ],
      },
    ],
  };
  expect(
    collectSectionSourceExcerpts(doc, {
      ...evidence,
      servicePeriod: {
        value: "总工期为768个日历天",
        source: periodSource,
      },
      scores: [
        {
          ...score,
          criterion: "施工方案针对性强，措施可行。",
          source: scoreSource,
        },
      ],
    }),
  ).toEqual({
    status: "ready",
    excerpts: [
      {
        kind: "service_period",
        source: periodSource,
        text: "总工期为768个日历天",
        truncated: false,
      },
      {
        kind: "technical_criterion",
        source: scoreSource,
        text: "施工方案针对性强，措施可行。",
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

const responseEvidence = {
  ...evidence,
  chapter: { id: "response", title: "技术和服务要求响应表" },
  scores: [
    {
      ...score,
      criterion: "逐项响应。★评审项1共1项，▲评审项1共1项，评审项2共2项。",
    },
  ],
};
function responseCopy() {
  const input = copy();
  const blocks = input.files[0].blocks;
  blocks.push(
    ...[
      "二、技术和服务要求",
      "【评审项1】1.1.交付清单",
      "1.1.1.清单字段",
      "按月归档。",
      "1.2.售后说明",
      "【★评审项1】服务窗口",
      "【▲评审项1】维修记录",
      "【评审项2】培训材料",
      "三、商务要求",
      "不应发送的其他文字",
    ].map((text, i) => ({ kind: "paragraph" as const, ordinal: 7 + i, text })),
  );
  return input;
}

test("响应表按三类序号分别取材，保留下级条款和出处，排除同级标题和商务段", () => {
  const copy = responseCopy();
  const result = collectSectionSourceExcerpts(copy, responseEvidence, true);
  if (result.status !== "ready") throw new Error(result.status);
  expect(result.excerpts.slice(2).map((e) => e.text)).toEqual([
    "【评审项1】1.1.交付清单\n1.1.1.清单字段\n按月归档。",
    "【★评审项1】服务窗口",
    "【▲评审项1】维修记录",
    "【评审项2】培训材料",
  ]);
  expect(result.excerpts[2].source).toMatchObject({
    ordinal: 8,
    label: "【评审项1】 · 块 8–10",
  });
  expect(
    collectSectionSourceExcerpts(copy, responseEvidence),
  ).not.toHaveProperty("responseColumns");
  expect(
    collectSectionSourceExcerpts(
      copy,
      { ...responseEvidence, chapter: evidence.chapter },
      true,
    ),
  ).not.toHaveProperty("responseColumns");
});

test.each(["缺号", "重号", "漏末项", "跳块", "末尾无边界", "同段多项", "过长"])(
  "逐项响应遇到%s时不返回部分原文",
  (caseName) => {
    const copy = responseCopy();
    const blocks = copy.files[0].blocks;
    const last = blocks.find((b) => b.ordinal === 14)!;
    if (caseName === "缺号") last.text = "【评审项3】培训";
    if (caseName === "重号") last.text = "【评审项1】重复";
    if (caseName === "漏末项") last.text = "培训";
    if (caseName === "跳块") blocks.splice(4, 1);
    if (caseName === "末尾无边界") blocks.splice(-2);
    if (caseName === "同段多项") last.text += "【评审项3】其他";
    if (caseName === "过长") last.text += "长".repeat(1200);
    expect(
      collectSectionSourceExcerpts(copy, responseEvidence, true).status,
    ).toBe(
      caseName === "过长" ? "source_excerpt_limit" : "requirements_incomplete",
    );
  },
);
