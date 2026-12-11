import { expect, test } from "vitest";
import {
  buildMessages,
  checkReply,
  examples,
  outputSchema,
  promptId,
  system,
} from "../../packages/prompts/src/outline.review/v1";

const nodes = ["n-1", "n-1-1", "n-2", "n-3-3"];

test("提示词声明只返回 issues 数组，并要求不重复程序检查", () => {
  expect(promptId).toBe("outline.review:v1");
  expect(outputSchema.required).toEqual(["issues"]);
  expect(system).toContain("ai_near_duplicate");
  expect(system).toContain("ai_structure");
  expect(system).toContain("programIssues");
  expect(buildMessages({ materialJson: "{}" })).toEqual([
    { role: "system", content: system },
    { role: "user", content: "{}" },
  ]);
});

test("合法回复保留节点、说明和建议，去掉首尾空白", () => {
  expect(checkReply(examples[0], nodes)).toEqual({
    ok: true,
    reply: {
      issues: [
        {
          code: "ai_near_duplicate",
          severity: "suggestion",
          nodeId: "n-3-3",
          message:
            "「3.3 故障处置技术措施」与同级「3.2 故障响应与处置流程」内容相近，响应会重复。",
          proposal: "把 3.3 收窄为灯具、线缆和控制器的诊断与修复工艺。",
        },
      ],
    },
  });
  expect(checkReply({ issues: [] }, nodes)).toEqual({
    ok: true,
    reply: { issues: [] },
  });
  expect(
    checkReply(
      {
        issues: [
          {
            code: "ai_structure",
            severity: "warning",
            message: "  缺少节能改造小节。  ",
            proposal: "   ",
          },
        ],
      },
      nodes,
    ),
  ).toEqual({
    ok: true,
    reply: {
      issues: [
        {
          code: "ai_structure",
          severity: "warning",
          message: "缺少节能改造小节。",
        },
      ],
    },
  });
});

test("形状、枚举和字段类型不符时判为 schema", () => {
  for (const value of [
    null,
    [],
    {},
    { issues: {} },
    { issues: [], extra: 1 },
    { issues: [null] },
    { issues: [{ code: "ai_structure", severity: "warning" }] },
    {
      issues: [
        { code: "duplicate_title", severity: "warning", message: "重复" },
      ],
    },
    {
      issues: [{ code: "ai_structure", severity: "info", message: "缺小节" }],
    },
    { issues: [{ code: "ai_structure", severity: "warning", message: " " }] },
    {
      issues: [
        {
          code: "ai_structure",
          severity: "warning",
          message: "缺小节",
          row: 3,
        },
      ],
    },
    {
      issues: [
        {
          code: "ai_structure",
          severity: "warning",
          message: "缺小节",
          nodeId: 7,
        },
      ],
    },
    {
      issues: [
        {
          code: "ai_structure",
          severity: "warning",
          message: "缺小节",
          proposal: 3,
        },
      ],
    },
  ])
    expect(checkReply(value, nodes)).toEqual({ ok: false, reason: "schema" });
});

test("意见指向不存在的节点、超长文本和过多条目分别拒绝", () => {
  expect(
    checkReply(
      {
        issues: [
          {
            code: "ai_structure",
            severity: "warning",
            message: "缺小节",
            nodeId: "n-9",
          },
        ],
      },
      nodes,
    ),
  ).toEqual({ ok: false, reason: "node" });
  expect(
    checkReply(
      {
        issues: [
          {
            code: "ai_structure",
            severity: "warning",
            message: "缺".repeat(201),
          },
        ],
      },
      nodes,
    ),
  ).toEqual({ ok: false, reason: "size" });
  expect(
    checkReply(
      {
        issues: Array.from({ length: 21 }, () => ({
          code: "ai_structure" as const,
          severity: "suggestion" as const,
          message: "缺小节",
        })),
      },
      nodes,
    ),
  ).toEqual({ ok: false, reason: "limit" });
});
