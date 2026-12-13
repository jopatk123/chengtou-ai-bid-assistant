import type { StepStatus } from "@chengtou/contracts";
import { Button } from "../../../../components/Button";
import { queryClient } from "../../../../queries/projects";
import { isDemoMode } from "../../../../queries/dataSource";
import { StepFrame } from "../StepFrame";
import { BusinessReviewPanel } from "./BusinessReviewPanel";
import { BusinessFillPanel } from "./BusinessFillPanel";
import { PricingPanel } from "./PricingPanel";
import { RuleTablesPanel } from "./RuleTablesPanel";

type Props = {
  projectId: string;
  step: "writing" | "export";
  status: StepStatus;
  confirmed: boolean;
  onTemplate: () => void;
};

export function BusinessStep({
  projectId,
  step,
  status,
  confirmed,
  onTemplate,
}: Props) {
  const panelProps = {
    projectId,
    demo: isDemoMode,
    onChanged: () =>
      queryClient.invalidateQueries({ queryKey: ["workbench", projectId] }),
  };
  return (
    <StepFrame
      step={step}
      status={status}
      description={
        step === "writing"
          ? "核对商务字段，按章处理需要人工确认的事项。"
          : "核对商务回填、报价与规则表。独立商务标可生成回填底稿；完整投标在导出步骤合并技术稿与商务底稿。"
      }
      actions={<Button onClick={onTemplate}>前往投标模版</Button>}
    >
      <div className="space-y-4 p-5">
        {confirmed ? (
          <>
            <BusinessFillPanel {...panelProps} />
            <BusinessReviewPanel {...panelProps} />
            <PricingPanel {...panelProps} />
            <RuleTablesPanel {...panelProps} />
          </>
        ) : (
          <p className="text-sm text-fg-subtle">
            请先在投标模版中导入商务底稿并确认字段清单。
          </p>
        )}
      </div>
    </StepFrame>
  );
}
