import { stepsForMode, type StepStatus } from "@chengtou/contracts";
import { CheckCircle2, ListTree, Sparkles } from "lucide-react";
import { useNavigation } from "../../../../stores/navigation";
import { useMemo, useState } from "react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Notice } from "../../../../components/Notice";
import { formatDateTime, formatNumber } from "../../../../lib/format";
import { isDemoMode } from "../../../../queries/dataSource";
import { useOutlineSelection } from "../../../../queries/outlineSelection";
import {
  OutlineConfirmAction,
  OutlineConfirmationNotice,
} from "./OutlineConfirmAction";
import { useOutlineReview } from "../../../../queries/outline";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { notYet } from "../../../shared/labels";
import { countLeaves, numberedTitles, totalTargetWords } from "../../outline";
import { Section } from "../../../../components/Panel";
import { OutlineScoreMapping } from "./OutlineScoreMapping";
import { ANALYSIS_STATE_META } from "../../../shared/labels";
import { Metric, StepFrame } from "../StepFrame";
import { outlineDraftKey, useOutlineDraftEdit } from "./outline-draft-editor";
import { OutlineCandidates } from "./OutlineCandidates";
import { OutlineEditor } from "./OutlineEditor";
import { OutlineReviewPanel } from "./OutlineReviewPanel";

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
  const navigate = useNavigation((s) => s.navigate);
  const [mappingPending, setMappingPending] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const steps = stepsForMode(data.project.mode);
  const next = steps[steps.indexOf("outline") + 1];
  const { data: review } = useOutlineReview(data.project.id);
  const titles = useMemo(() => numberedTitles(outline), [outline]);
  const included = outline.filter((node) => node.included !== false);
  const target = included.reduce(
    (sum, node) => sum + totalTargetWords(node),
    0,
  );
  const technical = scoreItems.filter((item) => item.category === "technical");
  const covered = technical.filter((item) => item.mappedNodeId).length;
  const scores = data.technicalScores;
  const pendingEdit = useOutlineDraftEdit(
    outlineDraftKey(
      data.project.id,
      scores?.lockedVersion ?? undefined,
      scores?.analysisRevision,
    ),
  );
  const selection = useOutlineSelection(
    data.project.id,
    !!scores,
    scores?.analysisRevision,
  );
  const confirmation = review?.confirmation;

  return (
    <StepFrame
      step="outline"
      status={status}
      description="核对章节、写作要点和评分关联。修改自动保存，确认后用于写作。"
      summary={
        scores && selection.data?.review ? (
          <>
            <Metric
              label="已选"
              value={selection.data.review.chapters.length + " 章"}
            />
            <Metric
              label="评分待处理"
              tone={
                selection.data.review.blockingScoreIds.length
                  ? "attention"
                  : undefined
              }
              value={selection.data.review.blockingScoreIds.length + " 项"}
            />
          </>
        ) : (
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
                  Math.abs(target - review.targetWords) >
                    review.targetWords * 0.1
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
        )
      }
      actions={
        <>
          {outline.length > 0 && (
            <Button icon={Sparkles} unavailable={notYet()}>
              生成子目录
            </Button>
          )}
          {scores ? (
            <OutlineConfirmAction
              projectId={data.project.id}
              selection={selection}
              hasPendingEdit={!!pendingEdit || mappingPending || previewing}
              onContinue={() =>
                navigate({
                  name: "workbench",
                  projectId: data.project.id,
                  step: next,
                })
              }
            />
          ) : (
            <Button
              variant="primary"
              icon={CheckCircle2}
              unavailable={notYet()}
            >
              确认一级目录
            </Button>
          )}
        </>
      }
    >
      {outline.length === 0 ? (
        <>
          {scores && (selection.data?.confirmation || selection.isError) && (
            <div className="px-5 pt-5">
              <OutlineConfirmationNotice selection={selection} />
            </div>
          )}
          <div className="@container p-5">
            <div className="grid min-w-0 grid-cols-1 gap-4">
              {scores ? (
                <div className="min-w-0">
                  <OutlineCandidates
                    state={selection.data}
                    scores={technical}
                    onPreview={setPreviewing}
                    mappingPending={mappingPending}
                    projectId={data.project.id}
                    scopeVersion={scores.lockedVersion ?? undefined}
                    confirmedAt={scores.confirmedAt}
                    analysisRevision={scores.analysisRevision}
                  />
                </div>
              ) : (
                <EmptyState
                  icon={ListTree}
                  title="尚未生成目录"
                  description="确认招标解析后，按投标文件格式生成一级目录。"
                  actions={
                    <Button
                      variant="primary"
                      icon={Sparkles}
                      unavailable={notYet()}
                    >
                      生成一级目录
                    </Button>
                  }
                  className={scores ? undefined : "h-full"}
                />
              )}
              {scores &&
                (!scores.confirmedAt ||
                  !!selection.data?.review?.chapters.length) && (
                  <div className="min-w-0">
                    <Section
                      title="目录评分依据"
                      description={
                        scores.confirmedAt && scores.result
                          ? `投标范围 V${scores.result.scopeVersion} · 评分结果 V${scores.result.version} · 已于 ${formatDateTime(scores.confirmedAt)} 确认`
                          : undefined
                      }
                    >
                      {!scores.confirmedAt ? (
                        <p>请先确认当前投标范围的招标解析结果。</p>
                      ) : scores.result?.manual ? (
                        <p>
                          技术评分要求已确认为「
                          {
                            ANALYSIS_STATE_META[scores.result.manual.state]
                              .label
                          }
                          」。
                          {scores.result.manual.reason}
                        </p>
                      ) : technical.length ? (
                        <OutlineScoreMapping
                          onPending={setMappingPending}
                          locked={!!pendingEdit || previewing}
                          projectId={data.project.id}
                          analysisRevision={scores.analysisRevision}
                          items={technical}
                        />
                      ) : (
                        <p>
                          已确认的结果仅含通用评分说明，没有可映射的评分项。
                        </p>
                      )}
                    </Section>
                  </div>
                )}
            </div>
          </div>
          {!isDemoMode &&
            selection.data?.confirmation &&
            !selection.data.needsReview &&
            !pendingEdit && (
              <div className="px-5 pb-5">
                <OutlineReviewPanel projectId={data.project.id} />
              </div>
            )}
        </>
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
                <OutlineReviewList
                  issues={review.items}
                  titles={titles}
                  provenance={review.provenance}
                  description={
                    review.reviewedAt
                      ? `${formatDateTime(review.reviewedAt)} 审核 · 意见不会自动修改目录`
                      : "尚未审核"
                  }
                  unavailable="演示数据不保存审核处理记录"
                />
              )}
            </aside>
          </div>
        </div>
      )}
    </StepFrame>
  );
}
