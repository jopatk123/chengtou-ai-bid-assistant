import { FinalRepairPanel } from "./FinalRepairPanel";
import { findingRows } from "../analysis/report-checks";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { RetryFigures } from "./RetryFigures";
import { ExportReview } from "./ExportReview";
import { SectionBatchPanel } from "../writing/SectionBatchPanel";
import { useTenderState } from "../analysis/useTenderState";
import { DraftChecklist } from "./DraftChecklist";
import {
  draftChapterNeedsAttention,
  finalExportBlockers,
  periodGateMessage,
  periodNoun,
} from "@chengtou/contracts";
import type { DraftExportMode, StepStatus } from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Eye, FileOutput, TriangleAlert } from "lucide-react";
import {
  selectDraftStyle,
  useDefaultDraftStyle,
  setDefaultDraftStyle,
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
  data,
  status,
  scope,
  onLocate,
  full,
}: {
  data: WorkbenchSnapshot;
  scope: number | null;
  onLocate: (step: "analysis" | "facts" | "outline" | "template") => void;
  full: boolean;
  status: StepStatus;
}) {
  const projectId = data.project.id;
  const tender = useTenderState(projectId, scope);
  const alerts = scope
    ? findingRows(data, scope, tender.data?.report?.findings ?? []).filter(
        (row) => row.kind === "风险与疑点" || row.kind === "内容冲突",
      )
    : [];
  const defaultStyle = useDefaultDraftStyle();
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
  const kind = data.tenderKind ?? "service";
  const blockers =
    review?.status === "ready"
      ? finalExportBlockers(review, review.snapshot.tenderKind ?? kind)
      : [];
  // 部分核实状态不改变快照指纹，存在阻断时旧定稿只能作为历史记录。
  const history = (query.data?.history ?? []).map((record) =>
    record.isCurrent &&
    (!review || (record.mode === "final" && blockers.length))
      ? { ...record, isCurrent: false }
      : record,
  );
  const chapters =
    review?.status === "ready"
      ? review.snapshot.chapters
      : review?.status === "no_current_body"
        ? review.chapters
        : [];
  const pending = chapters.filter(draftChapterNeedsAttention).length;

  // 只看该类型最新的一条：当前预检已被导出过才置灰，换回旧模板时允许重导把顺序顶回来。
  const verifiedFor = (mode: DraftExportMode) => {
    const record = history.find((entry) => entry.mode === mode);
    return !!record?.isCurrent && record.fileStatus === "verified";
  };
  const verifiedCurrent = verifiedFor("draft");
  const finalVerified = verifiedFor("final");

  const finalPending = publish.isPending && publish.variables?.mode === "final";

  const groups = review ? (query.data?.checklist ?? []) : [];
  const count = groups.reduce((sum, g) => sum + g.tasks.length, 0);
  const busy =
    query.isFetching || publish.isPending || library.isError || !hasStyle;
  const ready = review?.status === "ready";
  const figures = ready
    ? review.warnings.filter((w) => w.kind === "figure_unavailable")
    : [];
  const declarations = ready
    ? (review.snapshot.business?.fields.filter((f) => f.sme_values) ?? [])
    : [];
  const declaration = declarations.length
    ? (JSON.parse(String(declarations[0].sme_values)) as Record<string, string>)
    : null;
  const proofs = ready
    ? (review.snapshot.business?.fields.filter((f) => f.proof_labels) ?? [])
    : [];
  const team = ready
    ? (review.snapshot.business?.fields.filter((f) => f.person_summary) ?? [])
    : [];
  const canDraft =
    ready &&
    (review.snapshot.workMode !== "full" || !!review.snapshot.business);
  const total = chapters.filter((c) => c.status !== "container").length;
  const completed = chapters.filter((c) => c.status === "ready").length;
  return (
    <StepFrame
      step="export"
      status={status}
      description={`导出可编辑的${full ? "合册" : "技术标"}草稿或定稿。请在 WPS 更新域后核对目录与页码。`}
    >
      <div className="space-y-4 p-5">
        <Section
          title={
            query.isError
              ? "预检失败"
              : !review
                ? "正在预检…"
                : ready && !blockers.length
                  ? finalVerified
                    ? "当前定稿已导出"
                    : "已通过定稿检查"
                  : count
                    ? "定稿前需处理 " + count + " 项问题"
                    : "导出准备"
          }
          description={
            total
              ? "已采用 " + completed + " / " + total + " 节正文"
              : undefined
          }
          actions={
            <div className="flex flex-wrap gap-2">
              {(query.isError ||
                library.isError ||
                history.some(
                  (r) => r.isCurrent && r.fileStatus !== "verified",
                )) && (
                <Button
                  disabled={query.isFetching || publish.isPending}
                  onClick={() => {
                    void library.refetch();
                    void query.refetch();
                  }}
                >
                  重新预检
                </Button>
              )}
              {ready && (
                <>
                  {canDraft && (
                    <Button
                      icon={FileOutput}
                      disabled={busy || verifiedCurrent}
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
                          : pending || blockers.length
                            ? "保留缺项并导出草稿"
                            : "导出 Word 草稿"}
                    </Button>
                  )}
                  {!blockers.length && (
                    <Button
                      variant="primary"
                      icon={BadgeCheck}
                      disabled={busy || finalVerified}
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
                  )}
                </>
              )}
              {review?.status === "outline_required" && (
                <Button variant="primary" onClick={() => onLocate("outline")}>
                  前往确认目录
                </Button>
              )}
              {review?.status === "fact_required" && (
                <Button variant="primary" onClick={() => onLocate("facts")}>
                  前往核实{periodNoun(kind)}
                </Button>
              )}
              {ready && !canDraft && (
                <Button variant="primary" onClick={() => onLocate("template")}>
                  前往投标模板
                </Button>
              )}
              {count > 0 && (!ready || canDraft) && (
                <Button
                  variant="primary"
                  onClick={() =>
                    document
                      .getElementById("export-problems")
                      ?.scrollIntoView({ block: "start" })
                  }
                >
                  处理剩余问题
                </Button>
              )}
            </div>
          }
        >
          {ready && review.snapshot.business?.requiresPricedXml && (
            <p className="mb-3 text-sm">
              招标文件要求提交已标价工程量清单 XML 电子文档。Word
              合册只含报价表，请另行核对并提交 XML 文件。
            </p>
          )}
          {declaration && (
            <details className="mb-3 text-sm">
              <summary className="cursor-pointer">
                中小企业声明函 · {declarations.length}{" "}
                处，请核对承接企业与上一年度数据
              </summary>
              <dl className="my-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                {Object.entries({
                  buyer: "采购人",
                  project: "项目名称",
                  name: "采购标的",
                  industry: "所属行业",
                  company: "承接企业",
                  people: "从业人员（人）",
                  income: "营业收入（万元）",
                  assets: "资产总额（万元）",
                  size: "企业划型",
                }).map(([key, label]) => (
                  <div className="contents" key={key}>
                    <dt className="text-fg-muted">{label}</dt>
                    <dd>{declaration[key]}</dd>
                  </div>
                ))}
              </dl>
              <Button size="sm" onClick={() => onLocate("facts")}>
                核对项目事实
              </Button>
            </details>
          )}
          {proofs.length > 0 && (
            <details className="mb-3 text-sm">
              <summary className="cursor-pointer">
                企业资质与业绩 · {proofs.length} 组，请核对原件
              </summary>
              <p>
                请核对有效期、所属单位、凭证月份、签约和评价日期、公告网址及盖章。图片按关联记录或文件名匹配。
              </p>
              {proofs.map((f) => (
                <p className="mt-2" key={String(f.id)}>
                  {f.name} · {f.proof_summary}{" "}
                  {JSON.parse(String(f.proof_labels)).join("、")}{" "}
                  {f.proof_warning}
                </p>
              ))}
            </details>
          )}
          {team.length > 0 && (
            <details className="mb-3 text-sm">
              <summary className="cursor-pointer">
                人员附件 · {team.length} 人，请核对姓名和证明原件
              </summary>
              <p>按资信库文件名匹配。请在草稿中核对图片内容、有效期和归属。</p>
              {team.map((person) => (
                <p key={String(person.id)}>
                  {person.name} · {person.person_summary}
                </p>
              ))}
            </details>
          )}
          <div className="mb-3 space-y-1">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex max-w-full items-center gap-2">
                <label
                  htmlFor="draft-export-style"
                  className="shrink-0 text-xs font-medium text-fg-muted"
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
              {hasStyle && styleId !== defaultStyle && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDefaultDraftStyle(styleId)}
                >
                  设为默认样式
                </Button>
              )}
            </div>
            {library.isError && <p role="alert">无法读取模板列表，请重试。</p>}
            {preview.data?.status === "not_found" && (
              <p role="alert">所选模板已不存在，请选择其他模板。</p>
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
            <p>{periodGateMessage(kind)}</p>
          ) : review.status === "style_required" ? (
            <p>所选样式模板已不存在，请选择其他模板。</p>
          ) : (
            <div className="space-y-3">
              {review.status === "no_current_body" && (
                <p>请先采用至少一节基于当前版本的正文。</p>
              )}
              {ready && (
                <p className="text-xs text-fg-muted">
                  {canDraft
                    ? "草稿保留缺项和出处，定稿不含内部核对说明。"
                    : "请先确认商务模板，再导出合册。"}
                </p>
              )}
            </div>
          )}
          {publish.isError && (
            <p role="alert" className="text-stale-fg">
              {publish.error.message}
            </p>
          )}
        </Section>
        {history.length > 0 && (
          <LocalExportHistory
            projectId={projectId}
            history={history}
            preferredMode={
              publish.isSuccess ? publish.variables.mode : undefined
            }
            onError={() => query.refetch()}
          />
        )}
        {(alerts.length > 0 || tender.data?.progress) && (
          <Notice tone="stale" title="AI 检查报告" icon={TriangleAlert}>
            {tender.data?.progress ? "智能解析仍在进行。" : null}
            {alerts.length > 0 && (
              <>
                尚有 {alerts.length} 条风险、疑点或冲突未处理。
                {alerts
                  .slice(0, 3)
                  .map(({ f }) => f.label)
                  .join("、")}{" "}
              </>
            )}
            <Button size="sm" onClick={() => onLocate("analysis")}>
              返回招标解析核对
            </Button>
          </Notice>
        )}

        {chapters.some((c) => c.status === "missing") && (
          <SectionBatchPanel projectId={projectId} enabled exportReview />
        )}
        {figures.length > 0 && (
          <RetryFigures projectId={projectId} warnings={figures} />
        )}
        {ready && (
          <FinalRepairPanel
            key={"repairs-" + review.reviewKey}
            reviewKey={review.reviewKey}
            projectId={projectId}
          />
        )}
        {!query.isError && (
          <DraftChecklist projectId={projectId} groups={groups} />
        )}
        {ready && blockers.length > 0 && !count && (
          <p role="alert">{blockers.join("、")}</p>
        )}
        {ready && (
          <ExportReview
            key={review.reviewKey}
            projectId={projectId}
            chapters={chapters}
          />
        )}
        {chapters.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer">
              全部章节 · {total} 节正文
            </summary>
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
          </details>
        )}
      </div>
    </StepFrame>
  );
}
