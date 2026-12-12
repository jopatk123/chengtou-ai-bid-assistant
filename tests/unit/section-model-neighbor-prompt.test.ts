import { expect, test } from "vitest";
import {
  buildSystem,
  checkReply,
  examples,
  neighborRule,
  promptId,
} from "../../packages/prompts/src/writing.section/v6";

test("v6 在 v5 的知识声明之外写明相邻章节提要的用法", () => {
  expect(promptId).toBe("writing.section:v6");
  const system = buildSystem([]);
  expect(system).toContain(neighborRule);
  expect(system).toContain("neighbors");
  // 相邻提要只是上下文，不引入新的回复字段。
  expect(system).toContain("knowledgeIds");
  expect(buildSystem(["mermaid"])).toContain(neighborRule);
});

test("相邻提要不需要模型回填编号，回复结构不变", () => {
  const reply = { ...examples[0], citationIds: ["source-1"] };
  expect(checkReply(reply, ["source-1"], ["fact-1"], ["knowledge-1"])).toEqual({
    ok: true,
    reply,
  });
});
