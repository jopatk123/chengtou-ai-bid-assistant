import { expect, test } from "vitest";
import type { SectionBodyBlock } from "@chengtou/contracts";
import { inspectSectionLayout } from "../../apps/desktop/src/main/modules/writing/section-layout-checks";

const paragraph = (text: string): SectionBodyBlock => ({
  kind: "paragraph",
  text,
});
const figure = (caption: string): SectionBodyBlock => ({
  kind: "figure",
  generation: "mermaid",
  size: "wide",
  fit: "contain",
  alt: "流程图",
  caption,
  prompt: "graph TD;",
  assetId: null,
});
const table = (caption: string, columns: number): SectionBodyBlock => ({
  kind: "table",
  caption,
  headings: Array.from({ length: columns }, (_, i) => "列" + (i + 1)),
  rows: [Array.from({ length: columns }, () => "值")],
});

test("版式正常的正文不产生提示", () => {
  expect(
    inspectSectionLayout(
      [
        paragraph("本节说明巡检安排。"),
        { kind: "list", start: null, items: ["每周巡检一次"] },
        table("巡检记录", 4),
        figure("巡检流程"),
      ],
      { wantsImage: true, figureQuota: 1 },
    ),
  ).toEqual([]);
});

test("超过五百字的段落按段汇总提示", () => {
  const issues = inspectSectionLayout(
    [
      paragraph("巡".repeat(501)),
      paragraph("短段"),
      paragraph("检".repeat(600)),
    ],
    null,
  );
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({ code: "paragraph_too_long", count: 2 });
  expect(issues[0].message).toContain("500");
});

test("图注缺失或过长分别提示", () => {
  expect(
    inspectSectionLayout([figure("  "), figure("图".repeat(61))], null),
  ).toEqual([
    expect.objectContaining({ code: "figure_caption_empty", count: 1 }),
    expect.objectContaining({ code: "figure_caption_too_long", count: 1 }),
  ]);
  // 正好 60 字不算超长。
  expect(inspectSectionLayout([figure("图".repeat(60))], null)).toEqual([]);
});

test("配图超过计划配额或计划未启用配图时提示", () => {
  const issues = inspectSectionLayout([figure("流程一"), figure("流程二")], {
    wantsImage: false,
    figureQuota: 0,
  });
  expect(issues[0]).toMatchObject({ code: "figure_over_quota", count: 2 });
  expect(issues[0].message).toContain("未启用配图");
  expect(
    inspectSectionLayout([figure("流程一"), figure("流程二")], {
      wantsImage: true,
      figureQuota: 1,
    })[0],
  ).toMatchObject({ code: "figure_over_quota", count: 1 });
  // 没有历史计划时不比配额，只查其它规则。
  expect(inspectSectionLayout([figure("流程一")], null)).toEqual([]);
});

test("表格没有表题或超过八列时提示", () => {
  const issues = inspectSectionLayout(
    [table(" ", 3), table("宽表", 9), table("合格表", 8)],
    null,
  );
  expect(issues).toEqual([
    expect.objectContaining({ code: "table_caption_empty", count: 1 }),
    expect.objectContaining({ code: "table_too_wide", count: 1 }),
  ]);
});
