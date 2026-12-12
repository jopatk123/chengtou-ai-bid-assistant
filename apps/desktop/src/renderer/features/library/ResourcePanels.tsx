import type {
  StyleTemplate,
  StyleTemplateConfig,
  StyleTemplateDraft,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  Copy,
  Eye,
  FileUp,
  PencilLine,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Dialog } from "../../components/Dialog";
import { Notice } from "../../components/Notice";
import { formatDate, formatDateTime, formatNumber } from "../../lib/format";
import type { KnowledgeDoc } from "../../queries/library";
import { isDemoMode } from "../../queries/dataSource";
import { StyleTemplateEditor } from "./StyleTemplateEditor";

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
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<StyleTemplate | null>(null);
  const [imported, setImported] = useState<{
    draft: StyleTemplateDraft;
    missing: string[];
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<StyleTemplate | null>(
    null,
  );
  const importStyle = useMutation({
    mutationFn: () => window.library.importStyle(),
    onSuccess(result) {
      if (result.status === "ready") {
        setMessage(null);
        setImported({ draft: result.draft, missing: result.missing });
      } else if (result.status === "unsupported") {
        setMessage(
          result.reason === "not_word"
            ? "所选文件不是 Word 文档，请选择 .docx 文件。"
            : "无法读取所选文件，请确认它是未加密的 .docx 文档。",
        );
      }
    },
    onError: () => setMessage("暂时无法导入样式，请重试。"),
  });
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
  const remove = useMutation({
    mutationFn: (styleId: string) => window.library.deleteStyle(styleId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status !== "deleted") {
        setMessage("模板已不存在，请刷新后重试。");
        return;
      }
      setMessage(null);
      void client.invalidateQueries({ queryKey: ["library"] });
    },
    onError: () => {
      setPendingDelete(null);
      setMessage("暂时无法删除模板，请重试。");
    },
  });
  // 新建从「技术标通用」出发；列表异常为空时由界面空状态兜底。
  const base =
    rows.find((style) => style.id === "builtin-technical-standard")?.config ??
    rows[0]?.config;
  return (
    <div className="space-y-3">
      {!isDemoMode && (
        <div className="flex justify-end gap-2">
          <Button
            icon={FileUp}
            disabled={importStyle.isPending}
            onClick={() => importStyle.mutate()}
          >
            导入 Word 样式
          </Button>
          <Button
            variant="primary"
            icon={Plus}
            disabled={!base}
            onClick={() => setCreating(true)}
          >
            新建样式模板
          </Button>
        </div>
      )}
      {message && (
        <Notice tone="failed" icon={CircleAlert}>
          {message}
        </Notice>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] gap-4">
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
              <span className="text-2xs text-fg-subtle">
                更新于 {formatDate(style.updatedAt)}
              </span>
              {!isDemoMode && (
                <div className="mt-auto flex justify-end gap-1.5 pt-2">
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
                    <>
                      <Button
                        size="sm"
                        icon={PencilLine}
                        onClick={() => setEditing(style)}
                      >
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        icon={Trash2}
                        onClick={() => setPendingDelete(style)}
                      >
                        删除
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {!isDemoMode && base && (
        <StyleTemplateEditor
          open={creating || editing !== null || imported !== null}
          style={editing}
          draft={imported?.draft ?? null}
          missing={imported?.missing ?? []}
          base={base}
          onOpenChange={(open) => {
            if (open) return;
            setCreating(false);
            setEditing(null);
            setImported(null);
          }}
        />
      )}
      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="删除样式模板"
        description="模板和它的预览从本机资料库移除；已导出的历史快照不受影响。"
        footer={
          <>
            <Button onClick={() => setPendingDelete(null)}>取消</Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => pendingDelete && remove.mutate(pendingDelete.id)}
            >
              删除
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg">确认删除「{pendingDelete?.name}」？</p>
      </Dialog>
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
