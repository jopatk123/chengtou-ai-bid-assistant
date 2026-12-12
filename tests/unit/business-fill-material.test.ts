import { expect, test } from "vitest";
import { checkBusinessFillReply } from "../../apps/desktop/src/main/modules/business/business-fill-material";
import {
  matchKey,
  normalizeLabel,
} from "../../apps/desktop/src/main/modules/business/business-authorities";

const ids = new Set(["f1", "f2"]);

function reply(values: unknown[]): string {
  return JSON.stringify({ values });
}

test("标签归一保留含义后缀，别名归到同一口径", () => {
  expect(normalizeLabel(" 项目名称： ")).toBe("项目名称");
  expect(normalizeLabel("项目编号")).not.toBe(normalizeLabel("项目名称"));
  expect(matchKey("投标人名称")).toBe(matchKey("公司名称"));
  expect(matchKey("招标人")).toBe(matchKey("采购人"));
  expect(matchKey("招标编号")).toBe(matchKey("项目编号"));
});

test("合法回复：材料内每个 id 都有值或明确原因", () => {
  expect(
    checkBusinessFillReply(
      reply([
        { id: "f1", value: "福州市城投集团" },
        { id: "f2", value: null, reason: "招标文件未写明" },
      ]),
      ids,
    ),
  ).toEqual({
    status: "ready",
    values: [
      { fieldId: "f1", value: "福州市城投集团", reason: "" },
      { fieldId: "f2", value: null, reason: "招标文件未写明" },
    ],
  });
});

test("不合格回复整批作废，逐条给出原因", () => {
  const cases: [string, string][] = [
    ["not_json", "不是 JSON"],
    ["not_object", "null"],
    ["no_values", "{}"],
    ["unknown_field", reply([{ id: "编造", value: "x" }])],
    [
      "duplicate_field",
      reply([
        { id: "f1", value: "x" },
        { id: "f1", value: "y" },
      ]),
    ],
    [
      "reason_required",
      reply([
        { id: "f1", value: null },
        { id: "f2", value: "y" },
      ]),
    ],
    [
      "invalid_value",
      reply([
        { id: "f1", value: 3 },
        { id: "f2", value: "y" },
      ]),
    ],
    ["missing_field", reply([{ id: "f1", value: "x" }])],
  ];
  for (const [reason, content] of cases)
    expect(checkBusinessFillReply(content, ids)).toEqual({
      status: "invalid",
      reason,
    });
});
