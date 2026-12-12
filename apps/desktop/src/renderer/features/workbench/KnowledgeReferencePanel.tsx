import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Library, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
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
  function refresh() {
    for (const key of [
      "project-knowledge",
      "sectionDraft",
      "section-batch-preview",
      "localDraftExport",
      "workbench",
    ])
      void client.invalidateQueries({ queryKey: [key, projectId] });
    void client.invalidateQueries({ queryKey: ["projects"] });
  }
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
      setMessage(null);
      refresh();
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
      refresh();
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
        maxLength={100}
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
        {references.isError ? (
          <p role="alert">暂时无法读取项目引用。</p>
        ) : references.isPending ? (
          <p>正在读取…</p>
        ) : references.data.length ? (
          <ul className="divide-y divide-line" aria-label="项目引用">
            {references.data.map((row) => (
              <li className="space-y-1.5 py-2" key={row.documentId}>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-sm font-medium text-fg">
                    {row.title}
                  </span>
                  <Badge tone={row.stale ? "stale" : "done"}>
                    {row.missing ? "已删除" : row.stale ? "待复核" : "有效"}
                  </Badge>
                </div>
                <p className="break-words text-xs text-fg-muted">
                  {row.category} · v{row.documentVersion}
                </p>
                <div className="flex flex-wrap gap-2">
                  {row.stale &&
                    row.currentVersion !== null &&
                    row.currentVersion !== row.documentVersion && (
                      <Button
                        size="sm"
                        disabled={add.isPending}
                        onClick={() => add.mutate(row.documentId)}
                      >
                        更新到 v{row.currentVersion}
                      </Button>
                    )}
                  <Button
                    size="sm"
                    icon={Trash2}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(row.documentId)}
                  >
                    移除
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">尚未引用知识文档</p>
        )}
        {!!references.data?.length && (
          <p className="text-xs text-fg-muted">
            移除后停止取材，相关计划和正文将待复核。重新引用同一版本可恢复。
          </p>
        )}
      </section>
      {normalizedQuery && (
        <section>
          <h3 className="mb-2 text-xs font-medium text-fg-muted">检索结果</h3>
          {search.isError ? (
            <p role="alert">检索失败，请重试。</p>
          ) : search.isPending ? (
            <p>正在检索…</p>
          ) : search.data.length ? (
            <ul aria-label="检索结果" className="divide-y divide-line">
              {search.data.map((row) => {
                const added = references.data?.some(
                  (ref) => ref.documentId === row.documentId && !ref.stale,
                );
                return (
                  <li
                    className="space-y-1.5 py-2"
                    key={row.documentId + ":" + row.ordinal}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words text-sm font-medium">
                        {row.documentName}
                      </span>
                      <Button
                        size="sm"
                        icon={Plus}
                        disabled={added || add.isPending}
                        onClick={() => add.mutate(row.documentId)}
                      >
                        {added ? "已引用" : "引用"}
                      </Button>
                    </div>
                    <p className="break-words text-xs text-fg-muted">
                      {row.category} · {row.heading ?? "正文"} · {row.location}
                    </p>
                    <p
                      className="selectable line-clamp-4 break-words text-sm"
                      title={row.text}
                    >
                      {row.text}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-fg-muted">没有匹配的知识分块</p>
          )}
        </section>
      )}
    </div>
  );
}
