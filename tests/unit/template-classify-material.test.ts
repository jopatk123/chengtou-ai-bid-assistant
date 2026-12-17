import type { TemplateField, TemplateSummary } from "@chengtou/contracts";
import { expect, test } from "vitest";
import {
  checkClassifyReply,
  prepareClassifyMaterial,
} from "../../apps/desktop/src/main/modules/template/template-classify-material";

function field(overrides: Partial<TemplateField> = {}): TemplateField {
  return {
    id: "f1",
    chapterId: "c1",
    name: "项目名称",
    subject: "投标人",
    fillBy: "ai",
    kind: "text",
    signature: false,
    required: false,
    context: "项目名称：",
    status: "pending",
    version: 1,
    ...overrides,
  };
}

function summary(overrides: Partial<TemplateSummary> = {}): TemplateSummary {
  return {
    id: "t1",
    version: 1,
    sourceKind: "imported",
    status: "review",
    createdAt: "2026-12-13T00:00:00.000Z",
    blockCount: 4,
    chapters: [
      {
        id: "c1",
        title: "投标函",
        inOutline: false,
        startBlock: 0,
        endBlock: 4,
        fieldCount: 1,
      },
    ],
    fields: [field()],
    ...overrides,
  };
}

function ready(value: ReturnType<typeof prepareClassifyMaterial>) {
  if (value.status !== "ready") throw new Error("材料应就绪");
  return value;
}

test("材料只带字段名、原句与章节标题，不含值与本机路径", () => {
  const material = ready(
    prepareClassifyMaterial(
      summary({
        fields: [
          field({
            context: "  项目名称：\n  请填写   ",
            name: "项目名称",
          }),
        ],
      }),
    ),
  );
  expect(material.data.version).toBe("template-classify-material:v1");
  expect(material.data.chapters).toEqual([{ id: "c1", title: "投标函" }]);
  expect(material.data.fields).toEqual([
    {
      id: "f1",
      chapterId: "c1",
      name: "项目名称",
      context: "项目名称： 请填写",
    },
  ]);
  expect(material.materialJson).not.toContain("/Users/");
  expect(material.messages[1].content).toBe(material.materialJson);
  expect(material.reviewKey).toMatch(/^[a-f0-9]{64}$/);
  expect(material.fieldIds).toEqual(new Set(["f1"]));
});

test("没有模版、没有字段、字段都不归章节时给出阻断原因", () => {
  expect(prepareClassifyMaterial(null)).toEqual({
    status: "blocked",
    reason: "template_required",
  });
  expect(prepareClassifyMaterial(summary({ fields: [] }))).toEqual({
    status: "blocked",
    reason: "field_required",
  });
  expect(
    prepareClassifyMaterial(
      summary({ fields: [field({ chapterId: "已删除章节" })] }),
    ),
  ).toEqual({ status: "blocked", reason: "field_required" });
});

test("材料超出上限时阻断，不发给模型", () => {
  const fields = Array.from({ length: 900 }, (_, index) =>
    field({
      id: `f${index}`,
      name: `字段${index}`,
      context: "说明文字".repeat(20),
    }),
  );
  expect(prepareClassifyMaterial(summary({ fields }))).toEqual({
    status: "blocked",
    reason: "material_limit",
  });
});

test("原句过长被截断，材料指纹随内容变化", () => {
  const first = ready(prepareClassifyMaterial(summary()));
  const clipped = ready(
    prepareClassifyMaterial(
      summary({ fields: [field({ context: "说".repeat(400) })] }),
    ),
  );
  expect(clipped.data.fields[0].context.length).toBeLessThanOrEqual(161);
  expect(clipped.reviewKey).not.toBe(first.reviewKey);
});

function reply(fields: unknown[]): string {
  return JSON.stringify({ fields });
}

function suggestion(overrides: Record<string, unknown> = {}) {
  return {
    id: "f1",
    fillBy: "ai",
    kind: "text",
    required: true,
    signature: false,
    ...overrides,
  };
}

test("合法建议整批通过，签章位自动纠正为人工", () => {
  const checked = checkClassifyReply(
    reply([
      suggestion({ instruction: " 填项目名称 " }),
      suggestion({ id: "f2", signature: true, fillBy: "ai" }),
    ]),
    new Set(["f1", "f2"]),
  );
  if (checked.status !== "ready") throw new Error("建议应通过");
  expect(checked.suggestions).toEqual([
    {
      fieldId: "f1",
      fillBy: "ai",
      kind: "text",
      required: true,
      signature: false,
      instruction: "填项目名称",
    },
    {
      fieldId: "f2",
      fillBy: "manual",
      kind: "text",
      required: true,
      signature: true,
    },
  ]);
});

test("不合格回复整批作废，逐条给出原因", () => {
  const ids = new Set(["f1"]);
  const cases: [string, string][] = [
    ["not_json", "不是 JSON"],
    ["not_object", "null"],
    ["no_fields", "{}"],
    ["unknown_field", reply([suggestion({ id: "别的字段" })])],
    ["duplicate_field", reply([suggestion(), suggestion()])],
    ["unknown_enum", reply([suggestion({ fillBy: "human" })])],
    ["invalid_flag", reply([suggestion({ required: "yes" })])],
    [
      "instruction_too_long",
      reply([suggestion({ instruction: "长".repeat(81) })]),
    ],
  ];
  for (const [reason, content] of cases)
    expect(checkClassifyReply(content, ids)).toEqual({
      status: "invalid",
      reason,
    });
});
