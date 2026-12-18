import { describe, expect, test } from "vitest";
import type {
  BusinessFieldValue,
  PricingState,
  RuleTable,
  RuleTablesState,
} from "@chengtou/contracts";
import { businessTodos } from "../../../apps/desktop/src/renderer/features/workbench/automation/business-todos";

const field = (
  overrides: Partial<BusinessFieldValue> = {},
): BusinessFieldValue => ({
  fieldId: "a",
  name: "单位",
  chapterId: "1",
  status: "pending",
  signature: false,
  required: true,
  kind: "text",
  fillBy: "manual",
  ...overrides,
});

const pricing = (confirmedByUser: boolean): PricingState => ({
  items: [],
  summary: {
    totalFen: 0,
    totalCn: "零元整",
    currency: "CNY",
    taxNote: null,
    declaredTotalFen: null,
    declaredTotalCn: null,
    confirmedByUser,
  },
  issues: [],
  canConfirm: true,
});

const table = (
  status: RuleTable["status"],
  needsReview = false,
): RuleTable => ({
  id: status,
  chapterNodeId: "c",
  tableKey: "deviation",
  config: { columns: ["requirement"], source: "builtin" },
  result: { key: "deviation", rows: [] },
  status,
  version: 1,
  updatedAt: "2026-12-18T00:00:00.000Z",
  needsReview,
});

const rules = (overrides: Partial<RuleTablesState> = {}): RuleTablesState => ({
  tables: [],
  issues: [],
  canConfirm: false,
  allConfirmed: false,
  available: true,
  ...overrides,
});

describe("商务人工待办归纳", () => {
  test("缺查询结果不把未核、报价或规则表算进待办", () => {
    expect(businessTodos({})).toEqual([]);
    expect(
      businessTodos({
        fields: undefined,
        pricing: undefined,
        rules: undefined,
      }),
    ).toEqual([]);
    expect(businessTodos({ fields: [] })).toEqual([]);
  });

  test("按 queueFor 归纳未核字段与签章附件，已填和不适用不重复计入", () => {
    expect(
      businessTodos({
        fields: [
          field({ fieldId: "missing" }),
          field({ fieldId: "ai", status: "filled", source: "ai" }),
          field({ fieldId: "review", needsReview: true }),
          field({ fieldId: "seal", signature: true }),
          field({ fieldId: "file", kind: "attachment" }),
          field({ fieldId: "done", status: "filled", source: "user" }),
          field({ fieldId: "skip", status: "na" }),
        ],
      }).map(({ target, title }) => [target, title]),
    ).toEqual([["business-tasks", "未核字段 3 · 签章附件 2"]]);
  });

  test("只有签章或只有未核时不拼空段", () => {
    expect(
      businessTodos({
        fields: [field({ signature: true })],
      }).map(({ title }) => title),
    ).toEqual(["签章附件 1"]);
    expect(
      businessTodos({
        fields: [field({ status: "stale" })],
      }).map(({ title }) => title),
    ).toEqual(["未核字段 1"]);
  });

  test("报价未确认才列出，已确认不占一行", () => {
    expect(
      businessTodos({ pricing: pricing(false) }).map(({ target, title }) => [
        target,
        title,
      ]),
    ).toEqual([["business-prices", "报价待确认"]]);
    expect(businessTodos({ pricing: pricing(true) })).toEqual([]);
  });

  test("规则表不可用或缺表数据不误报，待核与未生成才列出", () => {
    expect(
      businessTodos({
        rules: rules({ available: false, unavailable: "独立商务标" }),
      }),
    ).toEqual([]);
    expect(
      businessTodos({
        rules: rules({
          available: true,
          tables: [table("confirmed"), table("confirmed")],
          allConfirmed: true,
          canConfirm: true,
        }),
      }),
    ).toEqual([]);
    expect(
      businessTodos({ rules: rules({ available: true, tables: [] }) }).map(
        ({ title }) => title,
      ),
    ).toEqual(["规则表未生成"]);
    expect(
      businessTodos({
        rules: rules({
          tables: [table("draft"), table("stale"), table("confirmed", true)],
        }),
      }).map(({ target, title }) => [target, title]),
    ).toEqual([["business-rules", "规则表待核 3"]]);
  });

  test("三类入口按任务、报价、规则表顺序各一条", () => {
    expect(
      businessTodos({
        fields: [field({ signature: true })],
        pricing: pricing(false),
        rules: rules({ tables: [table("draft")] }),
      }).map(({ id, target }) => [id, target]),
    ).toEqual([
      ["business-tasks", "business-tasks"],
      ["business-prices", "business-prices"],
      ["business-rules", "business-rules"],
    ]);
  });
});
