import { FACT_PLACEHOLDER, type StepStatus } from "@chengtou/contracts";
import {
  BookOpenCheck,
  CheckCircle2,
  Lock,
  Settings2,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { useFacts } from "../../../../queries/facts";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { MISSING_STRATEGY_META, notYet } from "../../../shared/labels";
import { AiMark } from "../../AiMark";
import { numberedTitles } from "../../outline";
import { Metric, StepFrame } from "../StepFrame";
import { FactTable } from "./FactTable";
import { FactDraftPanel } from "./FactDraftPanel";
import { FactSheetPanel } from "./FactSheetPanel";
import { PersonSelectionSection } from "./PersonSelectionSection";
import { ServicePeriodSection } from "./ServicePeriodSection";

export function FactsStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  return data.technicalScores ? (
    <RealFactsStep data={data} status={status} />
  ) : (
    <DemoFactsStep data={data} status={status} />
  );
}

function RealFactsStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  return (
    <StepFrame
      step="facts"
      status={status}
      description="先核对服务期限及原文出处，再维护全文统一口径的事实表。"
    >
      <div className="space-y-4 p-5">
        <ServicePeriodSection projectId={data.project.id} />
        <FactDraftPanel projectId={data.project.id} />
        <PersonSelectionSection projectId={data.project.id} />
        <FactSheetPanel projectId={data.project.id} />
      </div>
    </StepFrame>
  );
}

function DemoFactsStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const { data: sheet } = useFacts(data.project.id);
  const [selectedId, setSelectedId] = useState<string>();
  const titles = useMemo(() => numberedTitles(data.outline), [data.outline]);
  const items = sheet?.items ?? [];
  const placeholders = items.filter((item) => item.value === null).length;
  const unverified = items.filter(
    (item) => item.source === "ai" && item.value !== null && !item.verified,
  ).length;
  const changed = items.filter((item) => item.changedAt).length;

  return (
    <StepFrame
      step="facts"
      status={status}
      description="汇总全文统一口径，写作时每节只引用相关条目。修改事实只标记引用它的章节，不清空正文。"
      summary={
        sheet && (
          <>
            <Metric label="事实" value={items.length} />
            <Metric
              label="待填写"
              value={placeholders}
              tone={placeholders ? "danger" : undefined}
            />
            <Metric
              label="补全待核实"
              value={unverified}
              tone={unverified ? "attention" : undefined}
            />
            <Metric
              label="近期变更"
              value={changed}
              tone={changed ? "attention" : undefined}
            />
          </>
        )
      }
      actions={
        <>
          <Button icon={Sparkles} unavailable={notYet("M1-04-02")}>
            起草事实
          </Button>
          <Button
            variant="primary"
            icon={CheckCircle2}
            unavailable={notYet("M1-04-05")}
          >
            确认事实
          </Button>
        </>
      }
    >
      {!sheet ? (
        <EmptyState
          icon={BookOpenCheck}
          title="尚未起草项目事实"
          description="确认目录后，AI 将根据招标要求、资信库和知识库起草事实表。"
          className="h-full"
        />
      ) : (
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-4 py-2.5">
            <Settings2 className="size-4 text-fg-subtle" strokeWidth={1.75} />
            <span className="text-sm text-fg-muted">缺值方式（项目默认）</span>
            <span className="text-sm font-semibold text-fg">
              {MISSING_STRATEGY_META[sheet.defaultStrategy].label}
            </span>
            <span className="text-xs text-fg-subtle">
              {MISSING_STRATEGY_META[sheet.defaultStrategy].description}
            </span>
            <span className="ml-auto">
              <Button size="sm" unavailable={notYet("M1-04-03")}>
                修改
              </Button>
            </span>
          </div>
          {placeholders > 0 && sheet.defaultStrategy === "placeholder" && (
            <Notice
              tone="stale"
              icon={TriangleAlert}
              title={`${placeholders} 条事实为${FACT_PLACEHOLDER}`}
            >
              留占位模式下，进入写作前须补齐，或确认「保留占位继续」。人员、资质、业绩和招标硬性要求对应的承诺不能由
              AI 补全。
            </Notice>
          )}
          <Section
            title={
              <span className="flex items-center gap-2">
                事实表
                {sheet.provenance && <AiMark provenance={sheet.provenance} />}
              </span>
            }
            description={
              sheet.confirmedAt
                ? `${formatDateTime(sheet.confirmedAt)} 确认；之后的修改按依赖标记章节`
                : "尚未确认"
            }
            flush
          >
            <FactTable
              items={items}
              defaultStrategy={sheet.defaultStrategy}
              titles={titles}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          </Section>
          <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
            <Lock className="size-3.5" strokeWidth={1.75} />
            证件号、联系方式和财务信息不进入事实表与技术写作，只用于商务回填。
          </p>
        </div>
      )}
    </StepFrame>
  );
}
