import type {
  KnowledgeDocument,
  KnowledgeSearchHit,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  Info,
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
  const filter = category.trim();
  const documents = rows.filter(
    (row) =>
      (!filter || filter === row.category) &&
      (!isDemoMode || row.name.includes(normalizedQuery)),
  );
  const usage = useQuery({
    queryKey: ["knowledge-usage", pendingDelete?.id],
    queryFn: () => window.library.knowledgeUsage(pendingDelete!.id),
    enabled: pendingDelete !== null,
    gcTime: 0,
    refetchOnMount: "always",
  });
  function refreshLibrary() {
    for (const key of [
      "library",
      "knowledge-search",
      "project-knowledge-search",
      "knowledge-detail",
      "project-knowledge",
      "sectionDraft",
      "section-batch-preview",
      "workbench",
      "projects",
      "localDraftExport",
    ])
      void client.invalidateQueries({ queryKey: [key] });
  }
  const [noticeTone, setNoticeTone] = useState<"info" | "failed">("failed");
  function showError(text: string) {
    setNoticeTone("failed");
    setMessage(text);
  }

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
      const reasons = {
        unsupported_file: "格式不支持",
        too_large: "超过 20 MB",
        unreadable: "无法读取",
        empty: "没有可导入的正文",
      };
      setNoticeTone(result.failures.length ? "failed" : "info");
      setMessage(
        parts.join("，") +
          "。" +
          result.failures
            .map((item) => item.name + "（" + reasons[item.reason] + "）")
            .join("、"),
      );
      refreshLibrary();
    },
    onError: () => showError("暂时无法导入知识文档，请重试。"),
  });
  const remove = useMutation({
    mutationFn: (documentId: string) =>
      window.library.deleteKnowledge(documentId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status !== "deleted") {
        refreshLibrary();
        showError("文档已不存在，请刷新后重试。");
        return;
      }
      setMessage(null);
      setSelectedId(null);
      refreshLibrary();
    },
    onError: () => {
      setPendingDelete(null);
      showError("暂时无法删除知识文档，请重试。");
    },
  });
  const openSource = useMutation({
    mutationFn: (documentId: string) =>
      window.library.openKnowledge(documentId),
    onError: () => showError("暂时无法打开来源文件，请重试。"),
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
            maxLength={100}
            aria-label="搜索知识库"
            placeholder={
              isDemoMode ? "按文档名筛选" : "输入标题、关键词或正文内容"
            }
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="w-40">
          <span className="mb-1 block text-xs text-fg-muted">分类筛选</span>
          <Input
            maxLength={100}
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
                maxLength={100}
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
        <Notice
          tone={noticeTone}
          icon={noticeTone === "info" ? Info : CircleAlert}
        >
          {message}
        </Notice>
      )}
      {!isDemoMode && normalizedQuery ? (
        <DataTable
          rows={hits}
          rowKey={(row) => `${row.documentId}:${row.version}:${row.ordinal}`}
          empty={
            search.isError
              ? "检索失败，请重试。"
              : search.isPending
                ? "正在检索…"
                : "没有匹配的知识分块"
          }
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
          rows={documents}
          rowKey={(row) => row.id}
          empty={
            filter || normalizedQuery ? "没有匹配的知识文档" : "还没有知识文档"
          }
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
                          disabled={row.status === "indexing"}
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
              disabled={
                remove.isPending || usage.isFetching || !usage.isSuccess
              }
              onClick={() => pendingDelete && remove.mutate(pendingDelete.id)}
            >
              删除
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg">确认删除「{pendingDelete?.name}」？</p>
        {usage.isFetching ? (
          <p role="status">正在核对项目引用…</p>
        ) : usage.isError ? (
          <p role="alert">
            无法核对项目引用。
            <Button size="sm" onClick={() => void usage.refetch()}>
              重试
            </Button>
          </p>
        ) : (
          usage.data && (
            <div className="mt-3 space-y-2 text-sm">
              {usage.data.projects.length > 0 && (
                <>
                  <p className="text-stale-fg">
                    以下项目正在引用该文档，相关正文待复核期间，草稿导出会保留占位。
                  </p>
                  <ul className="max-h-52 space-y-2 overflow-auto">
                    {usage.data.projects.map((project) => (
                      <li key={project.projectId} className="break-words">
                        <strong>{project.name}</strong>
                        <p className="text-fg-muted">
                          {project.chapters.join("、") || "仅项目引用"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {usage.data.unavailable > 0 && (
                <p role="alert" className="text-stale-fg">
                  另有 {usage.data.unavailable} 个项目无法读取，引用情况未知。
                </p>
              )}
            </div>
          )
        )}
      </Dialog>
    </div>
  );
}
