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

test("评标项目表在三列同义名下按行抽取，宽松口径跳过价格分", () => {
  const rows = [
    ["评标项目", "评标分值", "评标方法描述"],
    ["B1.响应情况", "52", "完全满足招标文件要求的得52分。"],
    ["C1.产品能力1", "2", "每提供1个专利证书得0.5分，满分2分。"],
    ["价格项", "10", "按价格评分。报价得分=基准价/报价×10。"],
    ["合计", "64", "—"],
  ];
  const { items, rules, sources } = extractTechnicalScores(
    sample(rows, "第四章 资格审查与评标"),
  );
  expect(items.map(({ name, points }) => [name, points])).toEqual([
    ["B1.响应情况", 52],
    ["C1.产品能力1", 2],
  ]);
  expect(rules).toHaveLength(0);
  // 出处指向原表所在块，行号是表内 1 基行号。
  expect(sources[`f:1:1`]).toMatchObject({ ordinal: 1 });
  expect(items[1]).toMatchObject({ row: 3, sourceKey: "f:1:1" });
});

test("商务类评分表即使三列齐全也不进技术评分", () => {
  const rows = [
    ["评标项目", "评标分值", "评标方法描述"],
    ["资信业绩", "8", "按类似项目数量评分。"],
  ];
  expect(() => extractTechnicalScores(sample(rows, "商务评分表"))).toThrow(
    "技术评分表",
  );
});
