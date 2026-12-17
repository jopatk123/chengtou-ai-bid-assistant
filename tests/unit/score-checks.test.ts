import { expect, test } from "vitest";
import { scoreChecks } from "../../apps/desktop/src/main/modules/analysis/score-checks";
import type { TechnicalScores } from "@chengtou/contracts";
const source = {
  fileId: "a",
  generation: 1,
  ordinal: 1,
  label: "采购文件",
  block: { text: "评分标准", ordinal: 1 },
};
test("按技术评分原表查漏，混合表不把商务分算成技术分差额", () => {
  const rows = [
    ["类别", "评分项", "分值", "评分标准"],
    ["技术", "维护", "8", "维护说明"],
    ["商务", "业绩", "2", "业绩说明"],
    ["", "合计", "10", ""],
  ];
  const scores: TechnicalScores = {
    items: [],
    rules: [],
    sources: {
      table: { ...source, block: { ...source.block, kind: "table", rows } },
    },
  };
  expect(scoreChecks(scores)).toEqual([expect.stringContaining("维护")]);
  scores.items.push({
    id: "1",
    name: "维护",
    sourceKey: "table",
    row: 2,
    points: 8,
    criterion: "维护说明",
  });
  expect(scoreChecks(scores)).toEqual([]);
});
