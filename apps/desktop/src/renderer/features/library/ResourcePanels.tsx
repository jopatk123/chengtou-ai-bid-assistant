import { Copy, Eye, PencilLine } from "lucide-react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { formatDate, formatDateTime, formatNumber } from "../../lib/format";
import type { KnowledgeDoc, StyleTemplate } from "../../queries/library";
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

export function StyleTemplateList({ rows }: { rows: StyleTemplate[] }) {
  const unavailable = notYet("M1-08-04");
  return (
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
              {style.summary}
            </p>
            <div className="mt-auto flex items-center gap-1.5 pt-2">
              <span className="text-2xs text-fg-subtle">
                更新于 {formatDate(style.updatedAt)}
              </span>
              <span className="ml-auto flex gap-1.5">
                <Button size="sm" icon={Eye} unavailable={unavailable}>
                  预览
                </Button>
                <Button size="sm" icon={Copy} unavailable={unavailable}>
                  复制
                </Button>
                {!style.builtin && (
                  <Button size="sm" icon={PencilLine} unavailable={unavailable}>
                    编辑
                  </Button>
                )}
              </span>
            </div>
          </div>
        </article>
      ))}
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
