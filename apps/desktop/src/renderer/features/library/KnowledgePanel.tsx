import type {
  KnowledgeDocument,
  KnowledgeSearchHit,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  Eye,
  FileText,
  FolderOpen,
  Trash2,
  Upload,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Dialog } from "../../components/Dialog";
import { Input, SearchInput } from "../../components/Input";
import { Notice } from "../../components/Notice";
import { formatDateTime, formatNumber } from "../../lib/format";
import { isDemoMode } from "../../queries/dataSource";
import type { KnowledgeDoc } from "../../queries/library";

const STATUS = {
  ready: { label: "可检索", tone: "done" },
  indexing: { label: "分块中", tone: "running" },
  failed: { label: "失败", tone: "failed" },
} as const;

export function KnowledgePanel({ rows }: { rows: KnowledgeDoc[] }) {
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [importCategory, setImportCategory] = useState("未分类");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<KnowledgeDocument | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const normalizedQuery = query.trim();

  const search = useQuery({
    queryKey: ["knowledge-search", normalizedQuery, category.trim()],
    queryFn: () =>
      window.library.searchKnowledge({
        query: normalizedQuery,
        category: category.trim() || null,
      }),
    enabled: !isDemoMode && normalizedQuery.length > 0,
  });
  const detail = useQuery({
    queryKey: ["knowledge-detail", selectedId],
    queryFn: () => window.library.getKnowledge(selectedId ?? ""),
    enabled: !isDemoMode && selectedId !== null,
  });
  const importDocs = useMutation({
    mutationFn: () =>
      window.library.importKnowledge({
        category: importCategory.trim() || "未分类",
      }),
    onSuccess(result) {
      if (result.status === "cancelled") return;
      const parts = [
        `已导入 ${result.documents.length} 份`,
        `重复 ${result.duplicates} 份`,
        `失败 ${result.failures.length} 份`,
      ];
      setMessage(parts.join("，") + "。");
      void client.invalidateQueries({ queryKey: ["library"] });
      void client.invalidateQueries({ queryKey: ["knowledge-search"] });
    },
    onError: () => setMessage("暂时无法导入知识文档，请重试。"),
  });
  const remove = useMutation({
    mutationFn: (documentId: string) =>
      window.library.deleteKnowledge(documentId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status !== "deleted") {
        setMessage("文档已不存在，请刷新后重试。");
        return;
      }
      setMessage(null);
      setSelectedId(null);
      void client.invalidateQueries({ queryKey: ["library"] });
      void client.invalidateQueries({ queryKey: ["knowledge-search"] });
    },
    onError: () => {
      setPendingDelete(null);
      setMessage("暂时无法删除知识文档，请重试。");
    },
  });
  const openSource = useMutation({
    mutationFn: (documentId: string) =>
      window.library.openKnowledge(documentId),
    onError: () => setMessage("暂时无法打开来源文件，请重试。"),
  });

  const hits: KnowledgeSearchHit[] =
    !isDemoMode && normalizedQuery ? (search.data ?? []) : [];
  const categories = [...new Set(rows.map((row) => row.category))].sort();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-56 flex-1">
          <span className="mb-1 block text-xs text-fg-muted">检索知识</span>
          <SearchInput
            aria-label="搜索知识库"
            placeholder="输入标题、关键词或正文内容"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="w-40">
          <span className="mb-1 block text-xs text-fg-muted">分类筛选</span>
          <Input
            aria-label="知识分类筛选"
            list="knowledge-categories"
            placeholder="全部分类"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          />
          <datalist id="knowledge-categories">
            {categories.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </label>
        {!isDemoMode && (
          <>
            <label className="w-40">
              <span className="mb-1 block text-xs text-fg-muted">导入分类</span>
              <Input
                aria-label="知识导入分类"
                value={importCategory}
                onChange={(event) => setImportCategory(event.target.value)}
              />
            </label>
            <Button
              icon={Upload}
              disabled={importDocs.isPending}
              onClick={() => importDocs.mutate()}
            >
              导入知识库文档
            </Button>
          </>
        )}
      </div>
      {message && (
        <Notice tone="failed" icon={CircleAlert}>
          {message}
        </Notice>
      )}
      {!isDemoMode && normalizedQuery ? (
        <DataTable
          rows={hits}
          rowKey={(row) => `${row.documentId}:${row.version}:${row.ordinal}`}
          empty={search.isPending ? "正在检索…" : "没有匹配的知识分块"}
          columns={[
            {
              key: "document",
              header: "文档",
              render: (row) => (
                <span className="font-medium text-fg">{row.documentName}</span>
              ),
            },
            {
              key: "heading",
              header: "标题",
              width: "w-40",
              render: (row) => row.heading ?? "—",
            },
            {
              key: "text",
              header: "命中内容",
              render: (row) => <span title={row.text}>{row.text}</span>,
            },
            {
              key: "category",
              header: "分类",
              width: "w-28",
              render: (row) => row.category,
            },
            {
              key: "actions",
              header: "操作",
              width: "w-20",
              render: (row) => (
                <Button
                  size="sm"
                  icon={Eye}
                  onClick={() => setSelectedId(row.documentId)}
                >
                  查看
                </Button>
              ),
            },
          ]}
        />
      ) : (
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          empty="还没有知识文档"
          columns={[
            {
              key: "name",
              header: "文档",
              render: (row) => (
                <div className="min-w-0">
                  <span className="block truncate font-medium text-fg">
                    {row.name}
                  </span>
                  {row.error && (
                    <span className="block truncate text-2xs text-danger">
                      {row.error}
                    </span>
                  )}
                </div>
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
              render: (row) =>
                row.chunkCount ? formatNumber(row.chunkCount) : "—",
            },
            {
              key: "status",
              header: "状态",
              width: "w-24",
              render: (row) => (
                <Badge tone={STATUS[row.status].tone} dot>
                  {STATUS[row.status].label}
                </Badge>
              ),
            },
            {
              key: "imported",
              header: "导入时间",
              width: "w-36",
              render: (row) => (
                <span className="text-fg-muted tabular-nums">
                  {formatDateTime(row.importedAt)}
                </span>
              ),
            },
            ...(isDemoMode
              ? []
              : [
                  {
                    key: "actions",
                    header: "操作",
                    width: "w-40",
                    render: (row: KnowledgeDocument) => (
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          icon={Eye}
                          disabled={row.status !== "ready"}
                          onClick={() => setSelectedId(row.id)}
                        >
                          查看
                        </Button>
                        <Button
                          size="sm"
                          icon={FolderOpen}
                          onClick={() => openSource.mutate(row.id)}
                        >
                          原件
                        </Button>
                        <Button
                          size="sm"
                          icon={Trash2}
                          onClick={() => setPendingDelete(row)}
                        >
                          删除
                        </Button>
                      </div>
                    ),
                  },
                ]),
          ]}
        />
      )}
      <Dialog
        open={selectedId !== null}
        onOpenChange={(open) => !open && setSelectedId(null)}
        title={detail.data?.document.name ?? "知识分块"}
        description="分块保留来源文件位置；项目引用只记录版本，不复制正文。"
        footer={
          detail.data ? (
            <Button
              icon={FolderOpen}
              onClick={() => openSource.mutate(detail.data!.document.id)}
            >
              打开原件
            </Button>
          ) : undefined
        }
      >
        {detail.isPending ? (
          <p className="text-sm text-fg-muted">正在读取分块…</p>
        ) : detail.data ? (
          <div className="max-h-[55vh] space-y-3 overflow-auto">
            {detail.data.chunks.map((chunk) => (
              <article
                key={chunk.ordinal}
                className="rounded-md border border-line bg-subtle p-3"
              >
                <div className="mb-1 flex items-center gap-2 text-xs text-fg-muted">
                  <FileText className="size-3.5" />
                  <span>{chunk.heading ?? "正文"}</span>
                  <span className="ml-auto">{chunk.location}</span>
                </div>
                <p className="text-sm whitespace-pre-wrap text-fg">
                  {chunk.text}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="text-sm text-fg-muted">文档已不存在。</p>
        )}
      </Dialog>
      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="删除知识文档"
        description="文档、分块和检索索引会从本机资料库移除；项目引用会保留并标记为待复核。"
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
