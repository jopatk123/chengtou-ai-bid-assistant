import { expect, test } from "vitest";
import {
  evidenceRule,
  materialDataRule,
} from "../../packages/prompts/src/writing.section/v1";
import {
  bodyFormatRule,
  tableFormatRule,
} from "../../packages/prompts/src/writing.section/v2";
import {
  buildMessages,
  checkReply,
  examples,
  outputSchema,
  promptId,
  system,
} from "../../packages/prompts/src/writing.lengthAdjust/v2";

const citations = ["source-1", "source-2"];
const facts = ["fact-1"];

test("提示词只调整已采用正文的长度，材料仍只作数据", () => {
  expect(promptId).toBe("writing.lengthAdjust:v2");
  expect(outputSchema.required).toEqual([
    "format",
    "body",
    "citationIds",
    "factIds",
  ]);
  expect(system).toContain(materialDataRule);
  expect(system).toContain(evidenceRule);
  expect(system).toContain(bodyFormatRule);
  expect(system).toContain(tableFormatRule);
  expect(system).toContain("本次只在已采用正文的基础上调整长度");
  expect(system).toContain("保留原文里的事实、承诺、术语和评分口径");
  expect(system).toContain(
    "原文有表格时保留一张表格，原文没有表格时不新增表格",
  );
  // 表格有无跟随原文，不按计划里的 wantsTable 决定。
  expect(system).not.toContain("wantsTable");
  // 配图逐块原样保留，不再要求模型不用图片。
  expect(system).toContain("配图块逐块原样保留");
  expect(system).not.toContain("或图片");
  expect(buildMessages({ materialJson: "{}" })).toEqual([
    { role: "system", content: system },
    { role: "user", content: "{}" },
  ]);
});

test("回复校验与单节写作共用同一契约", () => {
  expect(checkReply(examples[0], citations, facts)).toEqual({
    ok: true,
    reply: examples[0],
  });
  // 不引用事实的正文合法。
  expect(
    checkReply({ ...examples[0], factIds: [] }, citations, facts),
  ).toMatchObject({ ok: true });
  for (const [raw, reason] of [
    [{ ...examples[0], citationIds: ["source-9"] }, "citation"],
    [{ ...examples[0], citationIds: [] }, "citation"],
    [{ ...examples[0], citationIds: ["source-1", "source-1"] }, "citation"],
    [{ ...examples[0], factIds: ["fact-9"] }, "fact"],
    [{ ...examples[0], factIds: ["fact-1", "fact-1"] }, "fact"],
    [{ ...examples[0], body: "  " }, "schema"],
    [{ ...examples[0], format: "html" }, "schema"],
    [{ ...examples[0], body: "中".repeat(100_001) }, "size"],
  ] as const) {
    expect(checkReply(raw, citations, facts)).toEqual({ ok: false, reason });
  }
});
