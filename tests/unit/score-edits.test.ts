import { expect, test } from "vitest";
import { scoreEditFields, type TechnicalScores } from "@chengtou/contracts";
import { updateScoreValues } from "../../apps/desktop/src/main/modules/outline/score-edits";

test("同名评分项分别编辑并保留行归属，通用说明独立保存", () => {
  const source = {
    fileId: "f",
    generation: 1,
    ordinal: 2,
    label: "评分表",
    block: { ordinal: 2, kind: "table" as const, text: "" },
  };
  const item = {
    id: "a",
    name: "维护",
    points: 2,
    criterion: "原标准",
    sourceKey: "table",
    row: 2,
  };
  const scores: TechnicalScores = {
    items: [item, { ...item, id: "b", row: 3 }],
    rules: [{ text: "规则", sourceKey: "table", row: 4 }],
    sources: { table: source },
  };
  const fields = scoreEditFields(scores);
  const values = fields.map((field) => field.value);
  expect(updateScoreValues(scores, values)).toBeNull();
  values[4] = "4.5";
  values[5] = "第二项标准";
  expect(updateScoreValues(scores, values)).toMatchObject({
    items: [item, { ...scores.items[1], points: 4.5, criterion: "第二项标准" }],
    rules: scores.rules,
    sources: scores.sources,
  });
  const onlyRules = { ...scores, items: [] };
  expect(updateScoreValues(onlyRules, ["修订规则"])).toMatchObject({
    items: [],
    rules: [{ ...scores.rules[0], text: "修订规则" }],
  });
});
