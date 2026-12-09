import type { StepStatus } from "@chengtou/contracts";
import { CheckCircle2, Play, ScanSearch } from "lucide-react";
import { useState } from "react";
import { StatusDot } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { cn } from "../../../../lib/cn";
import type {
  AnalysisGroup,
  AnalysisItem,
  WorkbenchSnapshot,
} from "../../../../queries/viewModels";
import {
  ANALYSIS_GROUP_LABEL,
  ANALYSIS_STATE_META,
  NOT_AVAILABLE,
} from "../../../shared/labels";
import { AnalysisDetail } from "./AnalysisDetail";
import { Metric, StepFrame } from "../StepFrame";

const GROUPS = Object.keys(ANALYSIS_GROUP_LABEL) as AnalysisGroup[];

const settled = (item: AnalysisItem) =>
  item.state === "found" ||
  item.state === "not_mentioned" ||
  item.state === "not_applicable";

export function AnalysisStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const items = data.analysis;
  const [selectedKey, setSelectedKey] = useState(items[0]?.key);
  const selected = items.find((item) => item.key === selectedKey);
  const required = items.filter((item) => item.required);
  const optional = items.filter((item) => !item.required);
  const failed = items.filter((item) => item.state === "failed").length;

  return (
    <StepFrame
      step="analysis"
      status={status}
      description="按 18 类解析项提取招标要求，每项结果附原文出处；必选项全部有效后才能确认本步骤。"
      summary={
        <>
          <Metric
            label="必选项"
            value={`${required.filter(settled).length}/${required.length}`}
          />
          <Metric
            label="可选项"
            value={`${optional.filter(settled).length}/${optional.length}`}
          />
          <Metric
            label="执行失败"
            value={failed}
            tone={failed ? "danger" : undefined}
          />
        </>
      }
      actions={
        <>
          <Button icon={Play} unavailable={NOT_AVAILABLE}>
            全部执行
          </Button>
          <Button
            variant="primary"
            icon={CheckCircle2}
            unavailable="确认解析结果尚未开放（工作包 M1-02-07）"
          >
            确认解析结果
          </Button>
        </>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          icon={ScanSearch}
          title="尚未执行招标解析"
          description="确认投标范围后，可在这里执行 18 类解析。"
          className="h-full"
        />
      ) : (
        <div className="flex h-full min-h-0">
          <nav
            aria-label="解析项"
            className="w-56 shrink-0 overflow-auto border-r border-line bg-surface py-2"
          >
            {GROUPS.map((group) => (
              <div key={group} className="mb-2">
                <h3 className="px-4 pt-1 pb-1 text-2xs font-semibold tracking-wider text-fg-subtle">
                  {ANALYSIS_GROUP_LABEL[group]}
                </h3>
                {items
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const meta = ANALYSIS_STATE_META[item.state];
                    const active = item.key === selectedKey;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setSelectedKey(item.key)}
                        className={cn(
                          "relative flex h-8 w-full items-center gap-2 px-4 text-left text-sm",
                          active
                            ? "bg-accent-soft font-medium text-accent-text"
                            : "text-fg hover:bg-subtle",
                        )}
                      >
                        {active && (
                          <span className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
                        )}
                        <StatusDot tone={meta.tone} />
                        <span className="min-w-0 flex-1 truncate">
                          {item.title}
                        </span>
                        {item.required && (
                          <span className="rounded-xs bg-accent-soft px-1 text-2xs font-medium text-accent-text">
                            必选
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            ))}
          </nav>
          <div className="min-w-0 flex-1 overflow-auto p-5">
            {selected && (
              <AnalysisDetail
                item={selected}
                scoreItems={data.scoreItems}
                outline={data.outline}
              />
            )}
          </div>
        </div>
      )}
    </StepFrame>
  );
}
