import type {
  BusinessFieldValue,
  PricingState,
  RuleTablesState,
} from "@chengtou/contracts";
import { queueFor } from "../steps/template/business-review";

export type BusinessTodoTarget =
  "business-tasks" | "business-prices" | "business-rules";

export type BusinessTodo = {
  id: string;
  target: BusinessTodoTarget;
  title: string;
};

export type BusinessTodosInput = {
  fields?: BusinessFieldValue[];
  pricing?: PricingState;
  rules?: RuleTablesState;
};

/**
 * 已确认模板后的商务人工待办：只根据已返回的查询归纳，缺数据不编造。
 * 字段按 queueFor 分成未核与签章附件；报价未确认、规则表待核各自一条。
 */
export function businessTodos(input: BusinessTodosInput): BusinessTodo[] {
  const todos: BusinessTodo[] = [];
  const fieldsTitle = fieldTodoTitle(input.fields);
  if (fieldsTitle)
    todos.push({
      id: "business-tasks",
      target: "business-tasks",
      title: fieldsTitle,
    });
  if (input.pricing && !input.pricing.summary.confirmedByUser)
    todos.push({
      id: "business-prices",
      target: "business-prices",
      title: "报价待确认",
    });
  const rulesTitle = ruleTodoTitle(input.rules);
  if (rulesTitle)
    todos.push({
      id: "business-rules",
      target: "business-rules",
      title: rulesTitle,
    });
  return todos;
}

function fieldTodoTitle(fields: BusinessFieldValue[] | undefined) {
  if (!fields) return;
  let review = 0;
  let seals = 0;
  for (const field of fields) {
    const queue = queueFor(field);
    if (!queue) continue;
    if (queue === "签章" || queue === "附件") seals += 1;
    else review += 1;
  }
  const parts: string[] = [];
  if (review) parts.push(`未核字段 ${review}`);
  if (seals) parts.push(`签章附件 ${seals}`);
  return parts.length ? parts.join(" · ") : undefined;
}

function ruleTodoTitle(rules: RuleTablesState | undefined) {
  if (!rules?.available) return;
  if (!rules.tables.length) return "规则表未生成";
  const pending = rules.tables.filter(
    (table) => table.needsReview || table.status !== "confirmed",
  ).length;
  return pending ? `规则表待核 ${pending}` : undefined;
}
