import { FACT_PLACEHOLDER } from "@chengtou/contracts";
import { cn } from "../../lib/cn";
import type { DemoFactItem } from "../../queries/facts";

/** 事实值的统一展示：占位醒目，未核实的 AI 补全值加虚线底色（FR-FCT-04、功能需求 §5.6 规则 2）。 */
export function FactValue({
  fact,
  className,
}: {
  fact: DemoFactItem;
  className?: string;
}) {
  if (fact.value === null) {
    return (
      <span
        className={cn(
          "rounded-xs bg-failed-soft px-1 font-medium text-failed-fg",
          className,
        )}
      >
        {FACT_PLACEHOLDER}
      </span>
    );
  }
  const unverified = fact.source === "ai" && !fact.verified;
  return (
    <span
      className={cn(
        "selectable",
        unverified &&
          "rounded-xs border border-dashed border-stale-fg/50 bg-stale-soft/70 px-1",
        className,
      )}
    >
      {fact.value}
    </span>
  );
}
