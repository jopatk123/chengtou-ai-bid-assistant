import { expect, test } from "vitest";
import {
  checkReply,
  examples,
  knowledgeRule,
  outputSchema,
  promptId,
  type SectionReply,
} from "../../packages/prompts/src/writing.section/v5";

const citations = ["source-1", "source-2"];
const facts = ["fact-1"];
const knowledge = ["knowledge-1", "knowledge-2"];

function reply(patch: Partial<Record<keyof SectionReply, unknown>> = {}) {
  return {
    ...examples[0],
    citationIds: [...citations].slice(0, 1),
    factIds: [...facts],
    ...patch,
  };
}

test("v5 让模型声明正文实际引用的知识编号", () => {
  expect(promptId).toBe("writing.section:v5");
  expect(outputSchema.required).toContain("knowledgeIds");
  expect(knowledgeRule).toContain("knowledgeIds");
  const result = checkReply(
    reply({ knowledgeIds: ["knowledge-2"] }),
    citations,
    facts,
    knowledge,
  );
  expect(result).toEqual({
    ok: true,
    reply: { ...reply({ knowledgeIds: ["knowledge-2"] }) },
  });
  expect(
    checkReply(reply({ knowledgeIds: [] }), citations, facts, knowledge),
  ).toMatchObject({ ok: true, reply: { knowledgeIds: [] } });
});

test("模型没声明知识时按未引用处理", () => {
  const withoutKnowledge = reply();
  delete (withoutKnowledge as Partial<SectionReply>).knowledgeIds;
  expect(
    checkReply(withoutKnowledge, citations, facts, knowledge),
  ).toMatchObject({ ok: true, reply: { knowledgeIds: [] } });
});

test("材料之外、重复或非字符串的知识编号被拒绝", () => {
  expect(
    checkReply(
      reply({ knowledgeIds: ["knowledge-9"] }),
      citations,
      facts,
      knowledge,
    ),
  ).toEqual({ ok: false, reason: "knowledge" });
  expect(
    checkReply(
      reply({ knowledgeIds: ["knowledge-1", "knowledge-1"] }),
      citations,
      facts,
      knowledge,
    ),
  ).toEqual({ ok: false, reason: "knowledge" });
  expect(
    checkReply(reply({ knowledgeIds: [1] }), citations, facts, knowledge),
  ).toEqual({ ok: false, reason: "knowledge" });
  expect(
    checkReply(reply({ knowledgeIds: ["knowledge-1"] }), citations, facts, []),
  ).toEqual({ ok: false, reason: "knowledge" });
});

test("多余的回复字段仍按结构错误拒绝", () => {
  expect(
    checkReply(
      { ...reply({ knowledgeIds: [] }), extra: true },
      citations,
      facts,
      knowledge,
    ),
  ).toEqual({ ok: false, reason: "schema" });
});
