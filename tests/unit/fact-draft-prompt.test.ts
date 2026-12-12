import { expect, test } from "vitest";
import {
  buildMessages,
  checkReply,
  examples,
  outputSchema,
  promptId,
  system,
} from "../../packages/prompts/src/facts.draft/v2";

test("提示词声明只返回分组，并禁止补全人员、资质、业绩和报价", () => {
  expect(promptId).toBe("facts.draft:v2");
  expect(outputSchema.required).toEqual(["groups"]);
  expect(
    outputSchema.properties.groups.items.properties.items.items.required,
  ).toEqual([
    "label",
    "category",
    "value",
    "sourceKind",
    "sourceNote",
    "hardRequirement",
  ]);
  expect(system).toContain("不得补全");
  expect(system).toContain("不得写出证件号、联系方式和财务信息");
  expect(buildMessages({ materialJson: "{}" })).toEqual([
    { role: "system", content: system },
    { role: "user", content: "{}" },
  ]);
});

test("合法回复去掉首尾空白，保留空值和枚举", () => {
  expect(checkReply(examples[0])).toEqual({
    ok: true,
    reply: {
      groups: [
        {
          title: "服务承诺",
          items: [
            {
              label: "服务期限",
              category: "schedule",
              value: "自合同签订之日起 12 个月",
              sourceKind: "tender",
              sourceNote: "材料 servicePeriod 给出服务期限。",
              hardRequirement: true,
            },
            {
              label: "资质名称",
              category: "qualification",
              value: "市政公用工程施工总承包二级",
              sourceKind: "credential",
              sourceNote: "材料 library.certificates 给出已有资质名称。",
              hardRequirement: false,
            },
            {
              label: "项目经理",
              category: "person",
              value: null,
              sourceKind: "tender",
              sourceNote: "评分标准要求提供项目经理姓名，材料未给出。",
              hardRequirement: true,
            },
          ],
        },
      ],
    },
  });
  expect(checkReply(examples[1])).toEqual({ ok: true, reply: { groups: [] } });
  expect(
    checkReply({
      groups: [
        {
          title: "  项目概况  ",
          items: [
            {
              label: "  实施地点  ",
              category: "other",
              value: "  杭州市  ",
              sourceKind: "ai",
              sourceNote: "  材料未给出，按缺值方式处理。  ",
              hardRequirement: false,
            },
          ],
        },
      ],
    }),
  ).toEqual({
    ok: true,
    reply: {
      groups: [
        {
          title: "项目概况",
          items: [
            {
              label: "实施地点",
              category: "other",
              value: "杭州市",
              sourceKind: "ai",
              sourceNote: "材料未给出，按缺值方式处理。",
              hardRequirement: false,
            },
          ],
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
    { groups: {} },
    { groups: [], extra: 1 },
    { groups: [null] },
    { groups: [{ title: "分组" }] },
    { groups: [{ title: "分组", items: {} }] },
    { groups: [{ title: " ", items: [] }] },
    { groups: [{ title: "分组", items: [], extra: 1 }] },
    { groups: [{ title: "分组", items: [null] }] },
    {
      groups: [
        { title: "分组", items: [{ label: "事实", category: "person" }] },
      ],
    },
    {
      groups: [
        {
          title: "分组",
          items: [
            {
              label: "事实",
              category: "unknown",
              value: null,
              sourceKind: "ai",
              sourceNote: "说明",
              hardRequirement: false,
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          title: "分组",
          items: [
            {
              label: "事实",
              category: "other",
              value: null,
              sourceKind: "other",
              sourceNote: "说明",
              hardRequirement: false,
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          title: "分组",
          items: [
            {
              label: "事实",
              category: "other",
              value: 7,
              sourceKind: "ai",
              sourceNote: "说明",
              hardRequirement: false,
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          title: "分组",
          items: [
            {
              label: "事实",
              category: "other",
              value: "   ",
              sourceKind: "ai",
              sourceNote: "说明",
              hardRequirement: false,
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          title: "分组",
          items: [
            {
              label: "事实",
              category: "other",
              value: null,
              sourceKind: "ai",
              sourceNote: "说明",
              hardRequirement: "true",
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          title: "分组",
          items: [
            {
              label: "事实",
              category: "other",
              value: null,
              sourceKind: "ai",
              sourceNote: "说明",
              hardRequirement: false,
              extra: 1,
            },
          ],
        },
      ],
    },
  ])
    expect(checkReply(value)).toEqual({ ok: false, reason: "schema" });
});

test("超长文本与超出条数上限分别拒绝", () => {
  const item = {
    label: "事实",
    category: "other",
    value: null,
    sourceKind: "ai",
    sourceNote: "说明",
    hardRequirement: false,
  };
  expect(
    checkReply({ groups: [{ title: "分".repeat(41), items: [] }] }),
  ).toEqual({ ok: false, reason: "size" });
  expect(
    checkReply({
      groups: [{ title: "分组", items: [{ ...item, label: "名".repeat(61) }] }],
    }),
  ).toEqual({ ok: false, reason: "size" });
  expect(
    checkReply({
      groups: [
        { title: "分组", items: [{ ...item, value: "值".repeat(4001) }] },
      ],
    }),
  ).toEqual({ ok: false, reason: "size" });
  expect(
    checkReply({
      groups: [
        { title: "分组", items: [{ ...item, sourceNote: "注".repeat(201) }] },
      ],
    }),
  ).toEqual({ ok: false, reason: "size" });
  expect(
    checkReply({
      groups: Array.from({ length: 13 }, () => ({ title: "分组", items: [] })),
    }),
  ).toEqual({ ok: false, reason: "limit" });
  expect(
    checkReply({
      groups: [
        { title: "分组", items: Array.from({ length: 41 }, () => item) },
      ],
    }),
  ).toEqual({ ok: false, reason: "limit" });
  expect(
    checkReply({
      groups: Array.from({ length: 10 }, () => ({
        title: "分组",
        items: Array.from({ length: 21 }, () => item),
      })),
    }),
  ).toEqual({ ok: false, reason: "limit" });
});
