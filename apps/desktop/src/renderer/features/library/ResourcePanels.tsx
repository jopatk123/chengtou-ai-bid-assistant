import type { StyleTemplate, StyleTemplateConfig } from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Copy, Eye, PencilLine } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Notice } from "../../components/Notice";
import { formatDate, formatDateTime, formatNumber } from "../../lib/format";
import type { KnowledgeDoc } from "../../queries/library";
import { isDemoMode } from "../../queries/dataSource";
import { notYet } from "../shared/labels";

const KNOWLEDGE_STATUS = {
  ready: { label: "可检索", tone: "done" },
  indexing: { label: "分块中", tone: "running" },
  failed: { label: "失败", tone: "failed" },
} as const;

export function KnowledgeTable({ rows }: { rows: KnowledgeDoc[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          key: "name",
          header: "文档",
          render: (row) => (
            <span className="font-medium text-fg">{row.name}</span>
          ),
        },
        {
          key: "category",
          header: "分类",
          width: "w-28",
          render: (row) => row.category,
        },
        {
          key: "chunks",
          header: "分块",
          width: "w-20",
          align: "right",
          render: (row) => (row.chunks ? formatNumber(row.chunks) : "—"),
        },
        {
          key: "status",
          header: "状态",
          width: "w-24",
          render: (row) => (
            <Badge tone={KNOWLEDGE_STATUS[row.status].tone} dot>
              {KNOWLEDGE_STATUS[row.status].label}
            </Badge>
          ),
        },
        {
          key: "imported",
          header: "导入时间",
          width: "w-32",
          render: (row) => (
            <span className="text-fg-muted tabular-nums">
              {formatDateTime(row.importedAt)}
            </span>
          ),
        },
      ]}
    />
  );
}

/** 一行版式摘要：纸张、边距、正文与页码；详细配置在编辑和预览里看。 */
function describeStyle({ page, body, pageNumber }: StyleTemplateConfig) {
  const { marginTopMm, marginBottomMm, marginLeftMm, marginRightMm } = page;
  const lineSpacing =
    body.lineSpacingMode === "exact"
      ? `固定 ${body.lineSpacing} 磅`
      : `${body.lineSpacing} 倍行距`;
  return [
    `${page.size} ${page.orientation === "landscape" ? "横向" : "纵向"}`,
    `边距 上 ${marginTopMm} / 下 ${marginBottomMm} / 左 ${marginLeftMm} / 右 ${marginRightMm} mm`,
    `正文 ${body.fontEastAsia} ${body.sizePt} 磅 · ${lineSpacing}`,
    pageNumber.enabled ? "页脚页码" : "无页码",
  ].join(" · ");
}

/** 样式模板（FR-LIB-08）：内置模板只能复制，自定义模板可编辑和删除。 */
export function StyleTemplateList({ rows }: { rows: StyleTemplate[] }) {
  const client = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const unavailable = notYet("M1-08-04");
  const copy = useMutation({
    mutationFn: (styleId: string) => window.library.copyStyle(styleId),
    onSuccess(result) {
      if (result.status !== "copied") {
        setMessage("模板已不存在，请刷新后重试。");
        return;
      }
      setMessage(null);
      void client.invalidateQueries({ queryKey: ["library"] });
    },
    onError: () => setMessage("暂时无法复制模板，请重试。"),
  });
  const preview = useMutation({
    mutationFn: (styleId: string) => window.library.previewStyle(styleId),
    onSuccess(result) {
      if (result.status === "ready") setMessage(null);
      else if (result.status === "not_found")
        setMessage("模板已不存在，请刷新后重试。");
      else setMessage("预览已生成，但系统默认程序无法打开。");
    },
    onError: () => setMessage("暂时无法生成预览，请重试。"),
  });
  return (
    <div className="space-y-3">
      {message && (
        <Notice tone="failed" icon={CircleAlert}>
          {message}
        </Notice>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-4">
        {rows.map((style) => (
          <article
            key={style.id}
            className="flex flex-col rounded-lg border border-line bg-surface"
          >
            <div className="flex h-28 items-center justify-center border-b border-line bg-subtle">
              <PagePreview />
            </div>
            <div className="flex flex-1 flex-col gap-1 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="min-w-0 flex-1 truncate text-md font-semibold text-fg">
                  {style.name}
                </h3>
                <Badge tone={style.builtin ? "neutral" : "accent"}>
                  {style.builtin ? "内置" : "自定义"}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-fg-muted">
                {describeStyle(style.config)}
              </p>
              <div className="mt-auto flex items-center gap-1.5 pt-2">
                <span className="text-2xs text-fg-subtle">
                  更新于 {formatDate(style.updatedAt)}
                </span>
                {!isDemoMode && (
                  <span className="ml-auto flex gap-1.5">
                    <Button
                      size="sm"
                      icon={Eye}
                      disabled={preview.isPending}
                      onClick={() => preview.mutate(style.id)}
                    >
                      预览
                    </Button>
                    <Button
                      size="sm"
                      icon={Copy}
                      disabled={copy.isPending}
                      onClick={() => copy.mutate(style.id)}
                    >
                      复制
                    </Button>
                    {!style.builtin && (
                      <Button
                        size="sm"
                        icon={PencilLine}
                        unavailable={unavailable}
                      >
                        编辑
                      </Button>
                    )}
                  </span>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/** 页面缩略示意：标题、正文行与页脚页码。 */
function PagePreview() {
  return (
    <div className="flex h-24 w-18 flex-col gap-1 rounded-xs border border-line bg-surface p-2 shadow-[0_1px_2px_rgb(0_0_0/0.06)]">
      <span className="h-1.5 w-8 rounded-full bg-fg-muted/60" />
      {[100, 92, 96, 70, 100, 84].map((width, index) => (
        <span
          key={index}
          className="h-0.5 rounded-full bg-fg-subtle/40"
          style={{ width: `${width}%` }}
        />
      ))}
      <span className="mt-auto h-0.5 w-2 self-center rounded-full bg-fg-subtle/60" />
    </div>
  );
}
