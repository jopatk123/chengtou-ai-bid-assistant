import { draftChapterPending } from "@chengtou/contracts";
import { finalExportBlockers } from "@chengtou/contracts";
import type {
  DraftExportMode,
  FigurePlaceholderWarning,
  FigureUnavailableWarning,
  StepStatus,
  UnverifiedFactWarning,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  ExternalLink,
  Eye,
  FileOutput,
  FolderOpen,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import {
  selectDraftStyle,
  useDraftStyleId,
} from "../../../../stores/draftStyle";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Select } from "../../../../components/Input";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime, formatNumber } from "../../../../lib/format";

import { StepFrame } from "../StepFrame";

export function LocalDraftExportStep({
  projectId,
  status,
}: {
  projectId: string;
  status: StepStatus;
}) {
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
      ]),
    onError: () => query.refetch(),
  });
  const reveal = useMutation({
    mutationFn: (record: { id: string; mode: DraftExportMode }) =>
      window.projects.revealDraftExport(projectId, record.id, record.mode),
    onError: () => query.refetch(),
  });
  const open = useMutation({
    mutationFn: (record: { id: string; mode: DraftExportMode }) =>
      window.projects.openDraftExport(projectId, record.id, record.mode),
    onError: () => query.refetch(),
  });
  const preview = useMutation({
    mutationFn: () => window.library.previewStyle(styleId),
  });
  const review = query.isError ? undefined : query.data?.review;
  const latest = query.data?.latest;
  const history = query.data?.history ?? [];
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
      status={verifiedCurrent ? "completed" : latest ? "stale" : status}
      description="只导出可编辑的技术标草稿。保留缺项标记，不生成定稿；目录与页码须在 WPS 更新域后核对。"
    >
      <div className="space-y-4 p-5">
        <Section
          title="草稿导出预检"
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
              {review.status === "ready" && blockers.length > 0 && (
                <Notice
                  tone="stale"
                  icon={TriangleAlert}
                  title="定稿前须先处理这些缺项"
                >
                  <ul className="mt-1 space-y-0.5">
                    {blockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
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
                  草稿保留缺项标记照常导出；定稿要求先把上面列出的缺项处理完，导出件里不允许再有待填写。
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
        {latest && (
          <Section
            title={
              latest.mode === "final" ? "最近一次定稿导出" : "最近一次草稿导出"
            }
            description={
              latest.isCurrent ? "来自当前版本" : "历史版本 · 不代表当前正文"
            }
          >
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="selectable break-all font-medium text-fg">
                  {latest.fileName}
                </p>
                {latest.style && (
                  <p className="mt-1 text-xs text-fg-muted">
                    {latest.style.name} · 版本 {latest.style.version}
                  </p>
                )}
                <p className="mt-1 text-xs text-fg-muted">
                  {formatDateTime(latest.publishedAt)} 保存
                  {latest.words !== null &&
                    ` · ${formatNumber(latest.words)} 字`}
                  {latest.placeholders !== null &&
                    ` · 待填写 ${latest.placeholders} 处`}
                  {latest.pageStatus === "pending_update"
                    ? " · 页码待更新域"
                    : " · 页数未核实"}
                </p>
                {latest.words !== null && (
                  <p className="mt-1 text-xs text-fg-subtle">
                    字数按导出时的文档统计，含标题和说明，不计标点、页眉页脚和域结果，可能与
                    WPS 显示不同。
                  </p>
                )}
              </div>
              {latest.fileStatus === "verified" ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    icon={ExternalLink}
                    disabled={open.isPending}
                    onClick={() =>
                      open.mutate({ id: latest.id, mode: latest.mode })
                    }
                  >
                    打开文件
                  </Button>
                  <Button
                    icon={FolderOpen}
                    disabled={reveal.isPending}
                    onClick={() =>
                      reveal.mutate({ id: latest.id, mode: latest.mode })
                    }
                  >
                    在文件夹中显示
                  </Button>
                </div>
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
                  {latest.fileStatus === "changed"
                    ? "请将改动过的文件改名或移走，再重新预检并导出。原文件不会被覆盖。"
                    : "重新导出可恢复当前版本的文件。"}
                </Notice>
              )}
            </div>
            {(open.isError || reveal.isError) && (
              <p role="alert" className="mt-2 text-stale-fg">
                无法定位原导出件，请重新预检。
              </p>
            )}
            {open.data?.status === "open_failed" &&
              open.variables?.id === latest.id && (
                <p role="alert" className="mt-2 text-stale-fg">
                  系统默认程序无法打开该文件，请到项目导出目录手动打开。
                </p>
              )}
            {latest.pageStatus === "pending_update" &&
              latest.fileStatus === "verified" && (
                <Notice
                  tone="info"
                  icon={RefreshCw}
                  title="页码待更新域：需在 WPS 更新域并核对"
                  className="mt-3"
                >
                  <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                    <li>
                      打开导出件，菜单「编辑 → 全选」后按 F9（Mac 上 F9
                      若被系统占用， 请按 fn+F9）。
                    </li>
                    <li>
                      如弹出「更新目录」对话框，选「更新整个目录」。确认目录和正文起始页均已显示页码。
                    </li>
                    <li>
                      目录也可单独用「引用 →
                      更新目录」更新；正文起始页的页码引用要按 F9 才会更新。
                    </li>
                    <li>
                      核对目录与正文页码。更新后请另存为副本，保留原导出件供校验。
                    </li>
                  </ol>
                </Notice>
              )}
          </Section>
        )}
        {history.length > 0 && (
          <Section
            title="导出记录"
            description="最近 20 条，新的在前；同一快照的草稿与定稿各留一条。"
          >
            <ul
              aria-label="导出记录"
              className="divide-y divide-line rounded-md border border-line"
            >
              {history.map((record) => (
                <li key={record.mode + record.id} className="space-y-1 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={record.mode === "final" ? "done" : "neutral"}>
                      {record.mode === "final" ? "定稿" : "草稿"}
                    </Badge>
                    <span className="selectable break-all text-sm font-medium text-fg">
                      {record.fileName}
                    </span>
                    <Badge tone={record.isCurrent ? "done" : "stale"}>
                      {record.isCurrent ? "当前正文" : "历史版本"}
                    </Badge>
                  </div>
                  <p className="text-xs text-fg-muted">
                    {formatDateTime(record.publishedAt)} 保存
                    {record.style &&
                      ` · ${record.style.name} 版本 ${record.style.version}`}
                    {record.words !== null &&
                      ` · ${formatNumber(record.words)} 字`}
                    {record.placeholders !== null &&
                      ` · 待填写 ${record.placeholders} 处`}
                    {record.pageStatus === "pending_update"
                      ? " · 页码待更新域"
                      : " · 页数未核实"}
                  </p>
                  {record.fileStatus === "verified" ? (
                    <Button
                      size="sm"
                      aria-label={`打开 ${record.fileName}`}
                      disabled={open.isPending}
                      onClick={() =>
                        open.mutate({ id: record.id, mode: record.mode })
                      }
                    >
                      打开
                    </Button>
                  ) : (
                    <p className="text-xs text-stale-fg">
                      {record.fileStatus === "missing"
                        ? "原文件已移走或删除"
                        : "原文件与保存记录不一致"}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </StepFrame>
  );
}
