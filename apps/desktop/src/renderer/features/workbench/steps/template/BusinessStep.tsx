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
          ? "先回填，再按待办核对候选、签章和缺少的资料。"
          : "当前可生成商务回填底稿。请核对留白、签章和附件。规则表仅随完整投标合册导出。"
      }
      actions={<Button onClick={onTemplate}>前往投标模板</Button>}
    >
      <div className="space-y-4 p-5">
        {confirmed ? (
          <>
            <BusinessFillPanel {...panelProps} reviewOnly={step === "export"} />
            <div id="business-tasks">
              <BusinessReviewPanel {...panelProps} />
            </div>
            {step === "writing" && (
              <>
                <div id="business-prices">
                  <PricingPanel {...panelProps} />
                </div>
                <div id="business-rules">
                  <RuleTablesPanel {...panelProps} />
                </div>
              </>
            )}
          </>
        ) : (
          <p className="text-sm text-fg-subtle">
            请先在投标模板中导入商务底稿并确认字段清单。
          </p>
        )}
      </div>
    </StepFrame>
  );
}
