import { useQuery } from "@tanstack/react-query";
import { businessFillOptions } from "../../../queries/businessFill";
import { pricingOptions } from "../../../queries/pricing";
import { ruleTablesOptions } from "../../../queries/ruleTables";
import { businessTodos, type BusinessTodoTarget } from "./business-todos";

/** 已确认模板的商务/完整标顶部：复用现有查询，精简一行人工待办。 */
export function BusinessTodos({
  projectId,
  onOpen,
}: {
  projectId: string;
  onOpen: (target: BusinessTodoTarget) => void;
}) {
  const business = useQuery({
    ...businessFillOptions(projectId),
    refetchInterval: (query) =>
      query.state.data?.latest?.status === "running" ? 1500 : false,
  });
  const pricing = useQuery(pricingOptions(projectId));
  const rules = useQuery(ruleTablesOptions(projectId));
  const todos = businessTodos({
    fields: business.data?.values,
    pricing: pricing.data,
    rules: rules.data,
  });
  if (!todos.length) return null;
  return (
    <nav
      aria-label="商务待办"
      className="flex flex-wrap items-center gap-3 text-xs text-fg-muted"
    >
      {todos.map((todo) => (
        <button
          key={todo.id}
          type="button"
          className="hover:text-accent-text"
          onClick={() => onOpen(todo.target)}
        >
          {todo.title}
        </button>
      ))}
    </nav>
  );
}
