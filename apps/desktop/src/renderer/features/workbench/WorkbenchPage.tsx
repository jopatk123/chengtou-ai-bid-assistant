import { WritingSummary } from "./steps/writing/WritingSummary";
import { resolveStepForMode, type StepKey } from "@chengtou/contracts";
import { FolderX } from "lucide-react";
import { Segmented } from "../../components/Tabs";
import { useEffect } from "react";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { useWorkbench } from "../../queries/projects";
import type { WorkbenchSnapshot } from "../../queries/viewModels";
import { useNavigation } from "../../stores/navigation";
import { useWorkbenchUi } from "../../stores/workbench";
import { ProjectHeader } from "./ProjectHeader";
import { StepBar } from "./StepBar";
import { AnalysisStep } from "./steps/analysis/AnalysisStep";
import { ExportStep } from "./steps/export/ExportStep";
import { FactsStep } from "./steps/facts/FactsStep";
import { ImportStep } from "./steps/import/ImportStep";
import { OutlineStep } from "./steps/outline/OutlineStep";
import { StepPlaceholder } from "./steps/StepPlaceholder";
import { BusinessStep } from "./steps/template/BusinessStep";
import { TemplateStep } from "./steps/template/TemplateStep";
import { WritingStep } from "./steps/writing/WritingStep";
import { DraftAssistant } from "./automation/DraftAssistant";
import { WorkbenchLayout } from "./WorkbenchLayout";

type WorkbenchPageProps = {
  projectId: string;
  step?: StepKey;
};

export function WorkbenchPage({ projectId, step }: WorkbenchPageProps) {
  const { data, isPending } = useWorkbench(projectId);
  const navigate = useNavigation((state) => state.navigate);

  useEffect(
    () => () => useWorkbenchUi.setState(useWorkbenchUi.getInitialState(), true),
    [],
  );

  useEffect(() => {
    if (!data) return;
    const current = resolveStepForMode(
      data.project.mode,
      step,
      data.project.lastStep,
    );
    if (step === current) return;
    if (!step && current === data.project.lastStep) return;
    navigate({ name: "workbench", projectId, step: current });
  }, [data, navigate, projectId, step]);

  if (isPending) return null;
  if (!data) {
    return (
      <EmptyState
        icon={FolderX}
        title="无法打开该项目"
        description="项目不存在，或项目文件夹已被移动。"
        actions={
          <Button onClick={() => navigate({ name: "projects" })}>
            返回项目列表
          </Button>
        }
        className="h-full"
      />
    );
  }

  const current = resolveStepForMode(
    data.project.mode,
    step,
    data.project.lastStep,
  );
  const stepData =
    current === "outline" &&
    data.technicalScores &&
    !data.technicalScores.confirmedAt
      ? { ...data, scoreItems: [] }
      : data;
  const goto = (next: StepKey, nodeId?: string) => {
    const target = resolveStepForMode(
      data.project.mode,
      next,
      data.project.lastStep,
    );
    if (nodeId) useWorkbenchUi.getState().selectNode(nodeId);
    navigate({ name: "workbench", projectId, step: target });
  };

  return (
    <WorkbenchLayout
      step={current}
      data={stepData}
      header={(panes) => (
        <>
          <ProjectHeader
            project={data.project}
            savedAt={data.savedAt}
            panes={panes}
          />
          <DraftAssistant
            key={projectId + data.project.mode}
            confirmed={data.template?.status === "confirmed"}
            onBusiness={(target) => {
              useWorkbenchUi.setState({ writingView: "business" });
              goto("writing");
              requestAnimationFrame(() =>
                document
                  .getElementById(target)
                  ?.scrollIntoView({ block: "start" }),
              );
            }}
            projectId={projectId}
            mode={data.project.mode}
            steps={data.project.steps}
            blockingScoreCount={data.project.blockingScoreCount}
            locked={Boolean(data.projectInfo?.lockedVersion)}
            onLocate={goto}
          />
        </>
      )}
      stepBar={
        <StepBar
          projectId={projectId}
          blocking={data.project.blockingScoreCount}
          mode={data.project.mode}
          steps={data.project.steps}
          current={current}
          onSelect={goto}
        />
      }
      onLocate={goto}
    >
      <StepContent
        key={projectId}
        step={current}
        data={stepData}
        onLocate={goto}
      />
    </WorkbenchLayout>
  );
}

function StepContent({
  step,
  data,
  onLocate,
}: {
  step: StepKey;
  data: WorkbenchSnapshot;
  onLocate: (step: StepKey, nodeId?: string) => void;
}) {
  const writingView = useWorkbenchUi((state) => state.writingView);
  const setWritingView = (view: "technical" | "business") =>
    useWorkbenchUi.setState({ writingView: view });
  const status = data.project.steps[step] ?? "not_started";
  if (
    data.project.mode === "business" &&
    (step === "writing" || step === "export")
  )
    return (
      <BusinessStep
        key={data.project.id}
        step={step}
        status={status}
        projectId={data.project.id}
        confirmed={data.template?.status === "confirmed"}
        onTemplate={() => onLocate("template")}
      />
    );
  switch (step) {
    case "import":
      return <ImportStep data={data} status={status} />;
    case "analysis":
      return <AnalysisStep data={data} status={status} />;
    case "outline":
      return <OutlineStep data={data} status={status} />;
    case "template":
      return (
        <TemplateStep
          sources={data.sources}
          onNext={() => onLocate("facts")}
          onWriting={() => {
            setWritingView("business");
            onLocate("writing");
          }}
          projectId={data.project.id}
          status={status}
          template={data.template}
          tenderKind={data.tenderKind}
        />
      );
    case "facts":
      return <FactsStep data={data} status={status} />;
    case "writing":
      if (data.project.mode === "full")
        return (
          <div className="flex h-full flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-5 py-2">
              <Segmented
                label="写作内容"
                value={writingView}
                options={[
                  { value: "technical", label: "技术正文" },
                  { value: "business", label: "商务回填" },
                ]}
                onChange={setWritingView}
              />
              {data.technicalScores && (
                <WritingSummary
                  projectId={data.project.id}
                  confirmed={data.template?.status === "confirmed"}
                  view={writingView}
                  onSwitch={setWritingView}
                />
              )}
            </div>
            <div className="min-h-0 flex-1">
              {writingView === "technical" ? (
                <WritingStep data={data} status={status} />
              ) : (
                <BusinessStep
                  step="writing"
                  status={status}
                  projectId={data.project.id}
                  confirmed={data.template?.status === "confirmed"}
                  onTemplate={() => onLocate("template")}
                />
              )}
            </div>
          </div>
        );
      return <WritingStep data={data} status={status} />;
    case "export":
      return <ExportStep data={data} status={status} onLocate={onLocate} />;
    default:
      return <StepPlaceholder step={step} status={status} />;
  }
}
