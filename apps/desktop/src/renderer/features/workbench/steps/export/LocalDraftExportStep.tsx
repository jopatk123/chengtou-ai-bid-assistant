import { draftChapterPending } from "@chengtou/contracts";
import type {
  FigurePlaceholderWarning,
  FigureUnavailableWarning,
  StepStatus,
  UnverifiedFactWarning,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileOutput, FolderOpen, TriangleAlert } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { StepFrame } from "../StepFrame";

export function LocalDraftExportStep({
  projectId,
  status,
}: {
  projectId: string;
  status: StepStatus;
}) {
  const queryKey = ["localDraftExport", projectId] as const;
  const client = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readDraftExportPage(projectId),
    refetchOnMount: "always",
  });
  const publish = useMutation({
    mutationFn: (reviewKey: string) =>
      window.projects.publishDraftExport(projectId, reviewKey),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: ["projects"] }),
      ]),
    onError: () => query.refetch(),
  });
  const reveal = useMutation({
    mutationFn: (id: string) =>
      window.projects.revealDraftExport(projectId, id),
    onError: () => query.refetch(),
  });
  const review = query.isError ? undefined : query.data?.review;
  const latest = query.data?.latest;
  const chapters =
    review?.status === "ready"
      ? review.snapshot.chapters
      : review?.status === "no_current_body"
        ? review.chapters
        : [];
  const pending = chapters.filter(draftChapterPending).length;
  const warnings = review?.status === "ready" ? review.warnings : [];
  const figureWarnings = warnings.filter(
    (warning): warning is FigurePlaceholderWarning =>
      warning.kind === "figure_placeholder",
  );
  const unavailableWarnings = warnings.filter(
    (warning): warning is FigureUnavailableWarning =>
      warning.kind === "figure_unavailable",
  );
  const unverifiedWarnings = warnings.filter(
    (warning): warning is UnverifiedFactWarning =>
      warning.kind === "unverified_fact",
  );
  const verifiedCurrent =
    !!latest?.isCurrent && latest.fileStatus === "verified";

  return (
    <StepFrame
      step="export"
      status={verifiedCurrent ? "completed" : latest ? "stale" : status}
      description="只导出可编辑的技术标草稿。保留缺项标记，不生成定稿或目录页码。"
    >
      <div className="space-y-4 p-5">
        <Section
          title="草稿导出预检"
          description="导出会锁定此处看到的目录与已采用正文，文件保存在项目的 exports 文件夹。"
          actions={
            <Button
              size="sm"
              disabled={query.isFetching || publish.isPending}
              onClick={() => void query.refetch()}
            >
              重新预检
            </Button>
          }
        >
          {query.isError ? (
            <p role="alert">无法读取导出预检，请重试。</p>
          ) : !review ? (
            <p role="status">正在预检…</p>
          ) : review.status === "outline_required" ? (
            <p>请先确认当前一级目录。</p>
          ) : review.status === "fact_required" ? (
            <p>请先确认当前服务期限。</p>
          ) : (
            <div className="space-y-3">
              {review.status === "no_current_body" && (
                <p>请先采用至少一节基于当前版本的正文。</p>
              )}
              <ul
                className="divide-y divide-line rounded-md border border-line"
                aria-label="待导出章节"
              >
                {chapters.map((chapter) => (
                  <li
                    key={chapter.id}
                    className="flex items-center justify-between gap-2 p-3"
                  >
                    <span>
                      {chapter.number ? chapter.number + " " : ""}
                      {chapter.title}
                    </span>
                    <Badge
                      tone={
                        chapter.status === "ready"
                          ? "done"
                          : chapter.status === "container"
                            ? "neutral"
                            : "stale"
                      }
                    >
                      {chapter.status === "ready"
                        ? "正文已采用"
                        : chapter.status === "container"
                          ? "包含子章节"
                          : chapter.status === "stale"
                            ? "待复核 · 保留占位"
                            : "待填写 · 保留占位"}
                    </Badge>
                  </li>
                ))}
              </ul>
              {review.status === "ready" && figureWarnings.length > 0 && (
                <Notice
                  tone="stale"
                  icon={TriangleAlert}
                  title="正文含配图占位，导出时按占位保留"
                >
                  <ul className="mt-1 space-y-0.5">
                    {figureWarnings.map((warning) => (
                      <li key={warning.chapterId}>
                        {warning.title}：{warning.figurePlaceholders} 处配图占位
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              {review.status === "ready" && unavailableWarnings.length > 0 && (
                <Notice
                  tone="stale"
                  icon={TriangleAlert}
                  title="部分配图无法导出，将按占位保留"
                >
                  <ul className="mt-1 space-y-0.5">
                    {unavailableWarnings.map((warning) => (
                      <li key={warning.chapterId}>
                        {warning.title}：{warning.figures}{" "}
                        张配图待生成、生成失败或格式不支持
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              {review.status === "ready" && unverifiedWarnings.length > 0 && (
                <Notice
                  tone="stale"
                  icon={TriangleAlert}
                  title="正文引用了未核实的 AI 补全值"
                >
                  <ul className="mt-1 space-y-0.5">
                    {unverifiedWarnings.map((warning) => (
                      <li key={warning.factId}>
                        事实「{warning.label}」：{warning.chapters.join("、")}
                        引用，请在事实表核实后再定稿
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              {review.status === "ready" && (
                <Button
                  variant="primary"
                  icon={FileOutput}
                  disabled={
                    query.isFetching || publish.isPending || verifiedCurrent
                  }
                  onClick={() => publish.mutate(review.reviewKey)}
                >
                  {publish.isPending
                    ? "正在保存…"
                    : verifiedCurrent
                      ? "当前草稿已保存"
                      : pending ||
                          unavailableWarnings.length ||
                          figureWarnings.length
                        ? "保留占位并导出草稿"
                        : "导出 Word 草稿"}
                </Button>
              )}
            </div>
          )}
          {publish.isError && (
            <p role="alert" className="mt-3 text-stale-fg">
              未确认保存成功。请重新预检，并检查项目导出目录；已有文件不会被覆盖。
            </p>
          )}
        </Section>
        {latest && (
          <Section
            title="最近一次草稿导出"
            description={
              latest.isCurrent ? "来自当前版本" : "历史版本 · 不代表当前正文"
            }
          >
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="selectable break-all font-medium text-fg">
                  {latest.fileName}
                </p>
                <p className="mt-1 text-xs text-fg-muted">
                  {formatDateTime(latest.publishedAt)} 保存 ·{" "}
                  {latest.pendingCount} 处章节占位 · 页数未核实
                </p>
              </div>
              {latest.fileStatus === "verified" ? (
                <Button
                  icon={FolderOpen}
                  disabled={reveal.isPending}
                  onClick={() => reveal.mutate(latest.id)}
                >
                  在文件夹中显示
                </Button>
              ) : (
                <Notice
                  tone="stale"
                  icon={TriangleAlert}
                  title={
                    latest.fileStatus === "missing"
                      ? "原文件已移走或删除"
                      : "原文件与保存记录不一致"
                  }
                >
                  不会覆盖已改动的文件。
                </Notice>
              )}
            </div>
            {reveal.isError && (
              <p role="alert" className="mt-2 text-stale-fg">
                无法定位原导出件，请重新预检。
              </p>
            )}
          </Section>
        )}
      </div>
    </StepFrame>
  );
}
