import { expect, test } from "vitest";
import type { WorkingCopy } from "@chengtou/contracts";
import {
  crossPageScores,
  gridEdges,
} from "../../apps/desktop/src/main/infra/content/pdf-score-grid";
import { extractTechnicalScores } from "../../apps/desktop/src/main/modules/outline/technical-scores";
import { extractPurchaser } from "../../apps/desktop/src/main/modules/analysis/purchaser";
import { extractDelivery } from "../../apps/desktop/src/main/delivery";
import { extractProjectOverview } from "../../apps/desktop/src/main/modules/project/project-overview";
import { extractOutlineCandidates } from "../../apps/desktop/src/main/modules/outline/outline-candidates";
import { layoutBlocks } from "../../apps/desktop/src/main/infra/content/pdf-text-layout";

const x = [10, 80, 150, 350, 390];
function page(rows: string[][], merged: number[]) {
  const edges = x.map((left) => ({
    left,
    right: left,
    top: 700,
    bottom: 700 - rows.length * 50,
  }));
  for (let i = 0; i <= rows.length; i++)
    edges.push({
      left: merged.includes(i) ? 80 : 10,
      right: 390,
      top: 700 - i * 50,
      bottom: 700 - i * 50,
    });
  return {
    edges,
    items: rows.flatMap((row, i) =>
      row.map((text, j) => ({
        text,
        width: 40,
        height: 10,
        x: x[j] + 2,
        y: 680 - i * 50,
      })),
    ),
  };
}
const first = page(
  [
    ["评分项目", "评分因素", "评审内容", "分值"],
    ["商务部分（10分）", "业绩", "合同", "10"],
    ["", "实施", "计划", "5"],
    ["", "质量保", "考查验", "5"],
  ],
  [3],
);
const next = page(
  [
    ["", "证", "收记录", ""],
    ["技术部分（15分）", "组织", "岗位", "5"],
    ["合计25", "", "", ""],
  ],
  [1],
);
function sample(texts: string[]): WorkingCopy {
  return {
    revision: "r",
    name: "工程",
    scopeId: "s",
    addendumDecisions: [],
    files: [
      {
        id: "f",
        name: "sample.pdf",
        generation: 1,
        blocks: texts.map((text, ordinal) => ({
          text,
          ordinal,
          kind: "paragraph",
          page: 1,
        })),
      },
    ],
  };
}
test("按跨页框线补齐类别，同一行跨页续接，排除商务分并保留准确行号", () => {
  const grid = crossPageScores(first, next, 680);
  if (!grid) throw Error("未合并");
  const copy = sample([]);
  copy.files[0].blocks.push({
    ordinal: 0,
    kind: "table",
    text: "评分",
    rows: grid.rows,
    page: 2,
    pageEnd: 3,
  });
  const result = extractTechnicalScores(copy);
  expect(result.items.map((i) => i.points)).toEqual([5, 5, 5]);
  expect(result.items[1]).toMatchObject({
    name: "质量保证",
    criterion: "考查验收记录",
    row: 4,
  });
});
test("缺边、跨页错位或分值不闭合均不合并", () => {
  expect(
    crossPageScores(first, { ...next, edges: next.edges.slice(1) }, 680),
  ).toBeUndefined();
  expect(
    crossPageScores(
      first,
      {
        ...next,
        edges: next.edges.map((e) => ({
          ...e,
          left: e.left + 5,
          right: e.right + 5,
        })),
      },
      680,
    ),
  ).toBeUndefined();
  expect(
    crossPageScores(
      first,
      {
        ...next,
        items: next.items.map((t) =>
          t.text === "5" ? { ...t, text: "6" } : t,
        ),
      },
      680,
    ),
  ).toBeUndefined();
});
test("PDF 绘图坐标应用嵌套变换并恢复原坐标系", () => {
  const path = [null, null, new Float32Array([2, 0, 2, 50])];
  expect(
    gridEdges(
      { save: 1, restore: 2, transform: 3, constructPath: 4 },
      {
        fnArray: [1, 3, 4, 2, 4],
        argsArray: [[], [2, 0, 0, -2, 10, 120], path, [], path],
      },
    ),
  ).toEqual([
    { left: 14, right: 14, top: 120, bottom: 20 },
    { left: 2, right: 2, top: 50, bottom: 0 },
  ]);
});
test("工程 PDF 区分采购人、完工期、章节和编号子项", () => {
  const copy = sample([
    "1.采购人信息",
    "名 称：测试学校",
    "2.代理机构",
    "名称：代理公司",
    "2 完工期 合同生效后30日历日内验收",
    "六、项目内容及需求：",
    "范围见附件。",
    "七、资格要求：",
    "1、资质证明",
    "响应文件主要目录",
    "一、商务文件",
    "1.1商务资料",
    "二、技术文件",
    "2.1技术内容",
    "正文",
    "三、其他",
  ]);
  expect(extractPurchaser(copy).map((f) => f.value)).toEqual(["测试学校"]);
  expect(extractDelivery(copy)[0].value).toBe("合同生效后30日历日内验收");
  expect(extractProjectOverview(copy).map((c) => c.text)).toEqual([
    "范围见附件。",
  ]);
  expect(extractOutlineCandidates(copy).map((c) => c.title)).toEqual([
    "一、商务文件",
    "二、技术文件",
  ]);
});
test("封面项目名称换行且后接编号，保留完整名称", () => {
  const blocks = layoutBlocks(
    ["项目名称：大学教学楼修缮及", "改造工程", "项目编号：A1"].map(
      (text, i) => ({
        text,
        x: 20,
        y: 500 - i * 24,
        height: 12,
        right: i === 1 ? 60 : 400,
      }),
    ),
  );
  expect(blocks[0].text).toBe("项目名称：大学教学楼修缮及改造工程");
});
