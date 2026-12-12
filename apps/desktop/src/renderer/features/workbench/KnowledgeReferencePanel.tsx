import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Library, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { EmptyState } from "../../components/EmptyState";
import { SearchInput } from "../../components/Input";
import { Notice } from "../../components/Notice";
import { isDemoMode } from "../../queries/dataSource";

export function KnowledgeReferencePanel({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const normalizedQuery = query.trim();
  const references = useQuery({
    queryKey: ["project-knowledge", projectId],
    queryFn: () => window.library.listProjectKnowledge(projectId),
    enabled: !isDemoMode,
  });
  const search = useQuery({
    queryKey: ["project-knowledge-search", normalizedQuery],
    queryFn: () =>
      window.library.searchKnowledge({
        query: normalizedQuery,
        limit: 20,
      }),
    enabled: !isDemoMode && normalizedQuery.length > 0,
  });
  const add = useMutation({
    mutationFn: (documentId: string) =>
      window.library.addProjectKnowledge(projectId, documentId),
    onSuccess(result) {
      if (result.status === "not_found") {
        setMessage("知识文档已不可用，请刷新后重试。");
        return;
      }
      if (result.status === "invalid") {
        setMessage("知识文档编号无效。");
        return;
      }
      setMessage(
        result.status === "already" ? "该文档已引用。" : "已加入项目引用。",
      );
      void client.invalidateQueries({
        queryKey: ["project-knowledge", projectId],
      });
    },
    onError: () => setMessage("暂时无法引用知识文档，请重试。"),
  });
  const remove = useMutation({
    mutationFn: (documentId: string) =>
      window.library.removeProjectKnowledge(projectId, documentId),
    onSuccess(result) {
      if (result.status !== "removed") {
        setMessage("引用已不存在，请刷新后重试。");
        return;
      }
      setMessage(null);
      void client.invalidateQueries({
        queryKey: ["project-knowledge", projectId],
      });
    },
    onError: () => setMessage("暂时无法移除引用，请重试。"),
  });

  if (isDemoMode)
    return (
      <EmptyState
        icon={Library}
        title="演示模式不连接本机知识库"
        description="正式版可检索资料库并记录项目引用版本。"
      />
    );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-4">
      <SearchInput
        aria-label="检索可引用知识"
        placeholder="检索资料库中的标题或正文"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {message && (
        <Notice tone="failed" icon={CircleAlert}>
          {message}
        </Notice>
      )}
      <section>
        <h3 className="mb-2 text-xs font-medium text-fg-muted">项目引用</h3>
        <DataTable
          rows={references.data ?? []}
          rowKey={(row) => row.documentId}
          empty="尚未引用知识文档"
          columns={[
            {
              key: "title",
              header: "文档",
              render: (row) => row.title,
            },
            {
              key: "category",
              header: "分类",
              width: "w-28",
              render: (row) => row.category,
            },
            {
              key: "version",
              header: "版本",
              width: "w-24",
              render: (row) =>
                row.missing
                  ? "已删除"
                  : `v${row.documentVersion}${row.stale ? ` → v${row.currentVersion ?? "—"}` : ""}`,
            },
            {
              key: "status",
              header: "状态",
              width: "w-24",
              render: (row) => (
                <Badge tone={row.stale ? "failed" : "done"} dot>
                  {row.stale ? "待复核" : "有效"}
                </Badge>
              ),
            },
            {
              key: "actions",
              header: "操作",
              width: "w-20",
              render: (row) => (
                <Button
                  size="sm"
                  icon={Trash2}
                  onClick={() => remove.mutate(row.documentId)}
                >
                  移除
                </Button>
              ),
            },
          ]}
        />
      </section>
      {normalizedQuery && (
        <section>
          <h3 className="mb-2 text-xs font-medium text-fg-muted">检索结果</h3>
          <DataTable
            rows={search.data ?? []}
            rowKey={(row) => `${row.documentId}:${row.version}:${row.ordinal}`}
            empty={search.isPending ? "正在检索…" : "没有匹配的知识分块"}
            columns={[
              {
                key: "document",
                header: "文档",
                render: (row) => row.documentName,
              },
              {
                key: "heading",
                header: "标题",
                width: "w-32",
                render: (row) => row.heading ?? "—",
              },
              {
                key: "text",
                header: "命中内容",
                render: (row) => <span title={row.text}>{row.text}</span>,
              },
              {
                key: "actions",
                header: "操作",
                width: "w-20",
                render: (row) => (
                  <Button
                    size="sm"
                    icon={Plus}
                    onClick={() => add.mutate(row.documentId)}
                  >
                    引用
                  </Button>
                ),
              },
            ]}
          />
        </section>
      )}
    </div>
  );
}
