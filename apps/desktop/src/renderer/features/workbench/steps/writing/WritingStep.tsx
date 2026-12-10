import type { StepStatus } from "@chengtou/contracts";
import { CheckCircle2, Layers } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../../../components/Button";
import { Segmented } from "../../../../components/Tabs";
import { formatNumber } from "../../../../lib/format";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { useWritingOverview } from "../../../../queries/writing";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { notYet } from "../../../shared/labels";
import {
  findNode,
  flattenTree,
  numberedTitles,
  totalTargetWords,
  totalWords,
} from "../../outline";
import { Metric, StepFrame } from "../StepFrame";
import { AssetsView } from "./AssetsView";
import { LocalSectionStep } from "./LocalSectionStep";
import { ChapterEditor } from "./ChapterEditor";
import { ConsistencyView } from "./ConsistencyView";
import { WritingProgress } from "./WritingProgress";

type View = "chapter" | "consistency" | "assets";

export function WritingStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  return data.technicalScores ? (
    <LocalSectionStep
      projectId={data.project.id}
      analysisRevision={data.technicalScores.analysisRevision}
      status={status}
    />
  ) : (
    <DemoWritingStep data={data} status={status} />
  );
}

function DemoWritingStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const { outline } = data;
  const projectId = data.project.id;
  const [view, setView] = useState<View>("chapter");
  const { data: overview } = useWritingOverview(projectId);
  const selectedId = useWorkbenchUi((state) => state.selectedNodeId);
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const titles = useMemo(() => numberedTitles(outline), [outline]);
  const included = outline.filter((node) => node.included !== false);
  const leaves = flattenTree(included).filter(
    (row) => !row.node.children && row.node.mode === "ai",
  );
  const written = leaves.filter((row) => row.node.words).length;
  const stale = leaves.filter((row) => row.node.status === "stale").length;
  const failed = leaves.filter((row) => row.node.status === "failed").length;
  const words = included.reduce((sum, node) => sum + totalWords(node), 0);
  const target = included.reduce(
    (sum, node) => sum + totalTargetWords(node),
    0,
  );

  const selected = findNode(outline, selectedId);
  const chapterRoot = outline.find((node) => findNode([node], selectedId));
  const conflicts = overview?.consistency.length ?? 0;
  const assets = overview?.assets ?? [];

  return (
    <StepFrame
      step="writing"
      status={status}
      description="按目录逐节生成技术正文与配图；手工修改优先，AI 重写与之冲突时保留为候选。"
      summary={
        <>
          <Metric label="已写" value={`${written}/${leaves.length} 节`} />
          <Metric
            label="全文"
            value={`${formatNumber(words)} / ${formatNumber(target)}`}
          />
          <Metric
            label="待复核"
            value={stale}
            tone={stale ? "attention" : undefined}
          />
          <Metric
            label="失败"
            value={failed}
            tone={failed ? "danger" : undefined}
          />
        </>
      }
      actions={
        <>
          <Button icon={Layers} unavailable={notYet("M1-05-05")}>
            批量写作
          </Button>
          <Button
            variant="primary"
            icon={CheckCircle2}
            unavailable={notYet("M1-09-02")}
          >
            确认本步骤
          </Button>
        </>
      }
    >
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-subtle px-5 py-1.5">
          <Segmented
            label="写作视图"
            value={view}
            onChange={setView}
            options={[
              { value: "chapter", label: "章节" },
              {
                value: "consistency",
                label: `一致性${conflicts ? ` · ${conflicts}` : ""}`,
              },
              { value: "assets", label: `配图 · ${assets.length}` },
            ]}
          />
          {view === "chapter" && selected && !selected.children && (
            <button
              type="button"
              onClick={() => chapterRoot && selectNode(chapterRoot.id)}
              className="text-xs text-fg-subtle hover:text-accent-text"
            >
              返回「{chapterRoot?.title}」进度
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {view === "chapter" &&
            (selected && !selected.children ? (
              <ChapterEditor
                key={selected.id}
                projectId={projectId}
                node={selected}
                title={titles.get(selected.id) ?? selected.title}
              />
            ) : (
              <WritingProgress outline={outline} rootId={chapterRoot?.id} />
            ))}
          {view === "consistency" && (
            <ConsistencyView
              issues={overview?.consistency ?? []}
              checkedAt={overview?.checkedAt}
              titles={titles}
              onOpenNode={() => setView("chapter")}
            />
          )}
          {view === "assets" && (
            <AssetsView
              assets={assets}
              titles={titles}
              onOpenNode={() => setView("chapter")}
            />
          )}
        </div>
      </div>
    </StepFrame>
  );
}
