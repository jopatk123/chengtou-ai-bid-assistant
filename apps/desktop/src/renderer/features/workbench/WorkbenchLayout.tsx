import { WritingDirectory } from "./steps/writing/WritingDirectory";
import { DraftContents } from "./steps/outline/DraftContents";
import { ReportContents } from "./steps/analysis/ReportContents";
import type { StepKey } from "@chengtou/contracts";
import { useEffect, useState, type ReactNode } from "react";
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  usePanelRef,
} from "react-resizable-panels";
import { cn } from "../../lib/cn";
import type { WorkbenchSnapshot } from "../../queries/viewModels";
import { useWorkbenchUi } from "../../stores/workbench";
import { BottomPanel } from "./BottomPanel";
import { OutlineTree } from "./OutlineTree";
import type { PaneToggles } from "./ProjectHeader";
import { ReferencePanel } from "./ReferencePanel";

type Pane = "left" | "right" | "bottom";

const BOTTOM_HEADER_HEIGHT = 37;

type WorkbenchLayoutProps = {
  step: StepKey;
  data: WorkbenchSnapshot;
  header: (panes: PaneToggles) => ReactNode;
  stepBar: ReactNode;
  onLocate: (step: StepKey, nodeId?: string) => void;
  children: ReactNode;
};

function Divider({ vertical }: { vertical?: boolean }) {
  return (
    <Separator
      className={cn(
        "bg-line transition-colors data-[separator=active]:bg-accent data-[separator=hover]:bg-accent",
        vertical ? "h-px" : "w-px",
      )}
    />
  );
}

/** 工作台四区布局（FR-PRJ-04）：左、右、底均可折叠和拖动，尺寸保存在本机。 */
export function WorkbenchLayout({
  step,
  data,
  header,
  stepBar,
  onLocate,
  children,
}: WorkbenchLayoutProps) {
  const writingView = useWorkbenchUi((state) => state.writingView);
  const right = usePanelRef();
  const refs = {
    left: usePanelRef(),
    right,
    bottom: usePanelRef(),
  };
  const revealed = useWorkbenchUi((state) => state.revealed);
  useEffect(() => {
    if (revealed && right.current?.isCollapsed()) right.current.expand();
  }, [revealed, right]);
  const [open, setOpen] = useState<Record<Pane, boolean>>({
    left: true,
    right: true,
    bottom: true,
  });
  const columns = useDefaultLayout({
    id: "workbench-columns",
    storage: localStorage,
  });
  const rows = useDefaultLayout({
    id: "workbench-rows",
    storage: localStorage,
  });

  const toggle = (pane: Pane) => {
    const panel = refs[pane].current;
    if (!panel) return;
    if (panel.isCollapsed()) panel.expand();
    else panel.collapse();
  };
  const track = (pane: Pane) => () => {
    const collapsed = refs[pane].current?.isCollapsed() ?? false;
    setOpen((prev) =>
      prev[pane] === !collapsed ? prev : { ...prev, [pane]: !collapsed },
    );
  };

  return (
    <div className="flex h-full flex-col">
      {header({ ...open, toggle })}
      {stepBar}
      <Group
        orientation="vertical"
        className="min-h-0 flex-1"
        defaultLayout={rows.defaultLayout}
        onLayoutChanged={rows.onLayoutChanged}
      >
        <Panel id="main" minSize={260}>
          <Group
            orientation="horizontal"
            className="h-full"
            defaultLayout={columns.defaultLayout}
            onLayoutChanged={columns.onLayoutChanged}
          >
            <Panel
              id="outline"
              panelRef={refs.left}
              defaultSize={272}
              minSize={220}
              maxSize={460}
              collapsible
              groupResizeBehavior="preserve-pixel-size"
              onResize={track("left")}
            >
              {step === "writing" &&
              data.technicalScores &&
              data.project.mode !== "business" &&
              (data.project.mode !== "full" || writingView === "technical") ? (
                <WritingDirectory projectId={data.project.id} />
              ) : step === "analysis" &&
                (data.project.mode === "business" || !data.outline.length) &&
                data.projectInfo?.lockedVersion ? (
                <ReportContents items={data.analysis} />
              ) : data.project.mode === "business" ? (
                <div className="space-y-3 p-4 text-sm text-fg-muted">
                  <h3 className="font-medium text-fg">商务底稿</h3>
                  <p>
                    按招标文件里的投标格式回填，导出前核对留白、签章和附件。
                  </p>
                  <button
                    type="button"
                    className="text-accent-fg hover:underline"
                    onClick={() =>
                      onLocate(
                        data.template?.status === "confirmed"
                          ? "writing"
                          : "template",
                      )
                    }
                  >
                    {data.template?.status === "confirmed"
                      ? "查看商务回填"
                      : "查看投标模板"}
                  </button>
                </div>
              ) : data.technicalScores && data.technicalScores.confirmedAt ? (
                <DraftContents
                  projectId={data.project.id}
                  scores={data.technicalScores}
                  editing={step === "outline"}
                  onOpen={() => onLocate("outline")}
                />
              ) : (
                <OutlineTree
                  nodes={data.outline}
                  scoreItems={data.scoreItems}
                />
              )}
            </Panel>
            <Divider />
            <Panel id="content" minSize={520}>
              {children}
            </Panel>
            <Divider />
            <Panel
              id="reference"
              panelRef={refs.right}
              defaultSize={360}
              minSize={280}
              maxSize={600}
              collapsible
              groupResizeBehavior="preserve-pixel-size"
              onResize={track("right")}
            >
              <ReferencePanel
                analysisRevision={
                  data.technicalScores?.confirmedAt
                    ? data.technicalScores.analysisRevision
                    : undefined
                }
                projectId={data.project.id}
                sources={data.sources}
                scoreItems={data.scoreItems}
                outline={data.outline}
              />
            </Panel>
          </Group>
        </Panel>
        <Divider vertical />
        <Panel
          id="bottom"
          panelRef={refs.bottom}
          defaultSize={188}
          minSize={140}
          maxSize={480}
          collapsible
          collapsedSize={BOTTOM_HEADER_HEIGHT}
          groupResizeBehavior="preserve-pixel-size"
          onResize={track("bottom")}
        >
          <BottomPanel
            tasks={data.tasks}
            todos={data.todos}
            aiCalls={data.aiCalls}
            collapsed={!open.bottom}
            onToggle={() => toggle("bottom")}
            onLocate={onLocate}
          />
        </Panel>
      </Group>
    </div>
  );
}
