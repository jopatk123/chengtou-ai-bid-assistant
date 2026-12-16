import { useTenderState } from "../analysis/useTenderState";
import { DraftChecklist } from "./DraftChecklist";
import {
  draftChapterNeedsAttention,
  finalExportBlockers,
} from "@chengtou/contracts";
import type {
  DraftExportMode,
  FigurePlaceholderWarning,
  FigureUnavailableWarning,
  StepStatus,
  UnverifiedFactWarning,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Eye, FileOutput, TriangleAlert } from "lucide-react";
import {
  selectDraftStyle,
  useDraftStyleId,
} from "../../../../stores/draftStyle";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Select } from "../../../../components/Input";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { LocalExportHistory } from "./LocalExportHistory";

import { StepFrame } from "../StepFrame";

export function LocalDraftExportStep({
  projectId,
  status,
  scope,
  onReview,
}: {
  projectId: string;
  scope: number | null;
  onReview: () => void;
  status: StepStatus;
}) {
  const tender = useTenderState(projectId, scope);
  const unchecked =
    tender.data?.report?.findings.filter((f) => f.status === "待核对") ?? [];
  const risks = unchecked.filter(
    (f) =>
      f.group === "否决风险" || f.group === "强制要求" || f.group === "疑点",
  );
  const styleId = useDraftStyleId(projectId);
  const library = useQuery({
    queryKey: ["library", "styles"],
    queryFn: () => window.library.listStyles(),
    refetchOnMount: "always",
  });
  const styles = library.data ?? [];
  const hasStyle = styles.some((style) => style.id === styleId);
  const queryKey = ["localDraftExport", projectId, styleId] as const;
  const client = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readDraftExportPage(projectId, styleId),
    refetchOnMount: "always",
  });
  const publish = useMutation({
    mutationFn: (request: { reviewKey: string; mode: DraftExportMode }) =>
      window.projects.publishDraftExport(
        projectId,
        request.reviewKey,
        styleId,
        request.mode,
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
      ]),
    onError: () => query.refetch(),
  });
  const preview = useMutation({
    mutationFn: () => window.library.previewStyle(styleId),
  });
  const review = query.isError ? undefined : query.data?.review;
  const history = query.data?.history ?? [];
  const chapters =
    review?.status === "ready"
      ? review.snapshot.chapters
      : review?.status === "no_current_body"
        ? review.chapters
        : [];
  const pending = chapters.filter(draftChapterNeedsAttention).length;
  const full =
    review?.status === "ready" && review.snapshot.workMode === "full";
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
  // 只看该类型最新的一条：当前预检已被导出过才置灰，换回旧模板时允许重导把顺序顶回来。
  const verifiedFor = (mode: DraftExportMode) => {
    const record = history.find((entry) => entry.mode === mode);
    return !!record?.isCurrent && record.fileStatus === "verified";
  };
  const verifiedCurrent = verifiedFor("draft");
  const finalVerified = verifiedFor("final");
  const blockers =
    review?.status === "ready" ? finalExportBlockers(review) : [];
  const finalPending = publish.isPending && publish.variables?.mode === "final";

  return (
    <StepFrame
      step="export"
      status={status}
      description={`导出可编辑的${full ? "合册" : "技术标"}草稿或定稿。请在 WPS 更新域后核对目录与页码。`}
    >
      <div className="space-y-4 p-5">
        {(unchecked.length > 0 || tender.data?.progress) && (
          <Notice tone="stale" title="招标响应清单" icon={TriangleAlert}>
            {tender.data?.progress ? "智能解析仍在进行。" : null}
            {unchecked.length > 0 && (
              <>
                尚有 {unchecked.length} 条待核对，其中 {risks.length}{" "}
                条涉及否决风险、强制要求或疑点。
                {risks
                  .slice(0, 3)
                  .map((f) => f.label)
                  .join("、")}{" "}
              </>
            )}
            <Button size="sm" onClick={onReview}>
              返回招标解析核对
            </Button>
          </Notice>
        )}
        <Section
          title={full ? "合册导出预检" : "技术标导出预检"}
          description="导出会锁定此处看到的目录与已采用正文，文件保存在项目的 exports 文件夹。"
          actions={
            <Button
              size="sm"
              disabled={query.isFetching || publish.isPending}
              onClick={() => {
                void library.refetch();
                void query.refetch();
              }}
            >
              重新预检
            </Button>
          }
        >
          <div className="mb-3 space-y-1">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-72 max-w-full space-y-1">
                <label
                  htmlFor="draft-export-style"
                  className="block text-xs font-medium text-fg-muted"
                >
                  样式模板
                </label>
                <Select
                  id="draft-export-style"
                  value={styleId}
                  disabled={publish.isPending || library.isPending}
                  onChange={(event) => {
                    preview.reset();
                    publish.reset();
                    selectDraftStyle(projectId, event.currentTarget.value);
                  }}
                >
                  {!hasStyle && (
                    <option disabled value={styleId}>
                      {library.isPending ? "正在读取模板…" : "请重新选择模板"}
                    </option>
                  )}
                  {styles.map((style) => (
                    <option key={style.id} value={style.id}>
                      {style.name}
                      {style.builtin ? "（内置）" : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                size="sm"
                icon={Eye}
                disabled={preview.isPending || !hasStyle}
                onClick={() => preview.mutate()}
              >
                预览版式
              </Button>
            </div>
            <p className="text-xs text-fg-subtle">
              样式决定纸张、标题、正文和页眉页脚，不改动正文；导出时连同配置一起锁定。
            </p>
            {library.isError && (
              <p role="alert">无法读取模板列表，请重新预检。</p>
            )}
            {preview.data?.status === "not_found" && (
              <p role="alert">所选模板已不存在，请重新预检并选择模板。</p>
            )}
            {preview.isError && (
              <p role="alert" className="text-xs text-stale-fg">
                暂时无法生成预览，请重试。
              </p>
            )}
            {preview.data?.status === "open_failed" && (
              <p role="alert" className="text-xs text-stale-fg">
                预览已生成，但系统默认程序无法打开。
              </p>
            )}
          </div>
          {query.isError ? (
            <p role="alert">无法读取导出预检，请重试。</p>
          ) : !review ? (
            <p role="status">正在预检…</p>
          ) : review.status === "outline_required" ? (
            <p>请先确认当前一级目录。</p>
          ) : review.status === "fact_required" ? (
            <p>请先确认当前服务期限。</p>
          ) : review.status === "style_required" ? (
            <p>所选样式模板已不存在，请重新预检并选择模板。</p>
          ) : (
            <div className="space-y-3">
              {review.status === "no_current_body" && (
                <p>请先采用至少一节基于当前版本的正文。</p>
              )}
              <DraftChecklist
                projectId={projectId}
                groups={query.data?.checklist ?? []}
              />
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
                  title="正文引用的事实仍需核实"
                >
                  <ul className="mt-1 space-y-0.5">
                    {unverifiedWarnings.map((warning) => (
                      <li key={warning.factId}>
                        事实「{warning.label}」：{warning.chapters.join("、")}
                        引用，请在事实表核实补全值或替换待处理资料
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              {review.status === "ready" && blockers.length > 0 && (
                <Notice
                  tone="stale"
                  icon={TriangleAlert}
                  title="定稿前须先处理这些缺项"
                >
                  <ul className="mt-1 space-y-0.5">
                    {blockers.map((blocker, index) => (
                      <li key={index}>{blocker}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {review.status === "ready" && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    icon={FileOutput}
                    disabled={
                      query.isFetching ||
                      publish.isPending ||
                      verifiedCurrent ||
                      (full && !review.snapshot.business) ||
                      library.isError ||
                      !hasStyle
                    }
                    onClick={() =>
                      publish.mutate({
                        reviewKey: review.reviewKey,
                        mode: "draft",
                      })
                    }
                  >
                    {publish.isPending && !finalPending
                      ? "正在保存…"
                      : verifiedCurrent
                        ? "当前草稿已保存"
                        : pending ||
                            unavailableWarnings.length ||
                            figureWarnings.length
                          ? "保留占位并导出草稿"
                          : "导出 Word 草稿"}
                  </Button>
                  <Button
                    icon={BadgeCheck}
                    disabled={
                      query.isFetching ||
                      publish.isPending ||
                      finalVerified ||
                      blockers.length > 0 ||
                      library.isError ||
                      !hasStyle
                    }
                    onClick={() =>
                      publish.mutate({
                        reviewKey: review.reviewKey,
                        mode: "final",
                      })
                    }
                  >
                    {finalPending
                      ? "正在保存…"
                      : finalVerified
                        ? "当前定稿已保存"
                        : "导出 Word 定稿"}
                  </Button>
                </div>
              )}
              {review.status === "ready" && (
                <p className="text-xs text-fg-subtle">
                  草稿保留缺项标记和出处。处理完缺项后可导出定稿，定稿不含内部核对说明和逐节出处。
                </p>
              )}
            </div>
          )}
          {publish.isError && (
            <p role="alert" className="mt-3 text-stale-fg">
              未确认保存成功。请重新预检，并检查项目导出目录；已有文件不会被覆盖。
            </p>
          )}
        </Section>
        {history.length > 0 && (
          <LocalExportHistory
            projectId={projectId}
            history={history}
            onError={() => query.refetch()}
          />
        )}
      </div>
    </StepFrame>
  );
}
