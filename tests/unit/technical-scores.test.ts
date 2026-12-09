import { expect, test } from "vitest";
import type { WorkingCopy } from "@chengtou/contracts";
import { extractTechnicalScores } from "../../apps/desktop/src/main/technical-scores";
function sample(rows: string[][], title: string): WorkingCopy {
  return {
    revision: "r",
    scopeId: "1",
    name: "一标",
    addendumDecisions: [],
    files: [
      {
        id: "f",
        name: "测试.docx",
        generation: 1,
        blocks: [
          { kind: "heading", ordinal: 0, level: 1, text: title },
          {
            kind: "table",
            ordinal: 1,
            rows,
            text: rows.map((r) => r.join(" | ")).join("\n"),
          },
        ],
      },
    ],
  };
}
test("通用表头需要技术上下文，混合表按行区分类别", () => {
  const rows = [
    ["评分项", "评分标准", "满分"],
    ["巡检", "按频率评分", "5分"],
  ];
  expect(() => extractTechnicalScores(sample(rows, "商务评分表"))).toThrow();
  expect(extractTechnicalScores(sample(rows, "技术评分表")).items).toHaveLength(
    1,
  );
  expect(
    extractTechnicalScores(
      sample(
        [
          ["评分项", "评分标准", "满分", "评分类别"],
          ["巡检", "按频率评分", "5", "技术"],
          ["报价", "按价格评分", "40", "商务"],
        ],
        "综合评分",
      ),
    ).items.map((item) => item.name),
  ).toEqual(["巡检"]);
});
test("通用规则不生成评分项，区间分值不冒充满分", () => {
  const header = ["技术评分项", "分值", "评分标准"];
  expect(
    extractTechnicalScores(
      sample([header, ["评分说明", "", "独立打分"]], "标段"),
    ).items,
  ).toEqual([]);
  expect(() =>
    extractTechnicalScores(
      sample([header, ["应急预案", "2–5", "按覆盖率评分"]], "标段"),
    ),
  ).toThrow("第 2 行");
});
