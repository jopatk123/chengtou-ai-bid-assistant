import type { StepStatus } from "@chengtou/contracts";
import { CheckCircle2, ListTree, SearchCheck, Sparkles } from "lucide-react";
import { useMemo } from "react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Notice } from "../../../../components/Notice";
import { formatDateTime, formatNumber } from "../../../../lib/format";
import { useOutlineReview } from "../../../../queries/outline";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { notYet } from "../../../shared/labels";
import { countLeaves, numberedTitles, totalTargetWords } from "../../outline";
import { Metric, StepFrame } from "../StepFrame";
import { OutlineEditor } from "./OutlineEditor";
import { ScoreCoverage } from "./ScoreCoverage";
import { OutlineReviewList } from "./OutlineReviewList";

export function OutlineStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const { outline, scoreItems } = data;
  const { data: review } = useOutlineReview(data.project.id);
  const titles = useMemo(() => numberedTitles(outline), [outline]);
  const included = outline.filter((node) => node.included !== false);
  const target = included.reduce(
    (sum, node) => sum + totalTargetWords(node),
    0,
  );
  const technical = scoreItems.filter((item) => item.category === "technical");
  const covered = technical.filter((item) => item.mappedNodeId).length;
  const confirmation = review?.confirmation;

  return (
    <StepFrame
      step="outline"
      status={status}
      description="按投标文件格式生成一级目录，映射技术评分项，按字数细化子目录并审核；确认本次投标包含的章节。"
      summary={
        outline.length > 0 && (
          <>
            <Metric
              label="拟导出"
              value={`${included.length}/${outline.length} 章`}
            />
            <Metric label="小节" value={countLeaves(included)} />
            <Metric
              label="目标字数"
              value={formatNumber(target)}
              tone={
                review &&
                Math.abs(target - review.targetWords) > review.targetWords * 0.1
                  ? "attention"
                  : undefined
              }
            />
            <Metric
              label="评分覆盖"
              value={`${covered}/${technical.length}`}
              tone={covered < technical.length ? "attention" : undefined}
            />
          </>
        )
      }
      actions={
        <>
          <Button icon={Sparkles} unavailable={notYet("M1-03-04")}>
            生成子目录
          </Button>
          <Button icon={SearchCheck} unavailable={notYet("M1-03-05")}>
            目录审核
          </Button>
          <Button
            variant="primary"
            icon={CheckCircle2}
            unavailable={notYet("M1-03-07")}
          >
            确认一级目录
          </Button>
        </>
      }
    >
      {outline.length === 0 ? (
        <EmptyState
          icon={ListTree}
          title="尚未生成目录"
          description="确认招标解析后，按投标文件格式生成一级目录。"
          actions={
            <Button
              variant="primary"
              icon={Sparkles}
              unavailable={notYet("M1-03-01")}
            >
              生成一级目录
            </Button>
          }
          className="h-full"
        />
      ) : (
        <div className="@container min-h-full">
          <div className="grid gap-4 p-5 @5xl:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="min-w-0 space-y-4">
              {confirmation && (
                <Notice
                  tone="neutral"
                  icon={CheckCircle2}
                  title={`一级目录已于 ${formatDateTime(confirmation.confirmedAt)} 确认`}
                >
                  {confirmation.includedCount}/{confirmation.chapterCount}{" "}
                  章拟导出，技术评分覆盖 {confirmation.coveredScores}/
                  {confirmation.technicalScores}
                  。之后修改目录只标记受影响的节点和子树为「待复核」，不清空正文。
                </Notice>
              )}
              <OutlineEditor nodes={outline} scoreItems={scoreItems} />
            </div>
            <aside className="grid min-w-0 content-start gap-4 @2xl:grid-cols-2 @5xl:grid-cols-1">
              <ScoreCoverage scoreItems={scoreItems} titles={titles} />
              {review && review.items.length > 0 && (
                <OutlineReviewList review={review} titles={titles} />
              )}
            </aside>
          </div>
        </div>
      )}
    </StepFrame>
  );
}
