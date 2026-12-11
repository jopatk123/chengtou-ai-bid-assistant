import type { ConsistencyOrigin } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, RefreshCw, TriangleAlert } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { writingConsistencyOptions } from "../../../../queries/writingConsistency";
import { useNavigation } from "../../../../stores/navigation";

const ORIGIN: Record<ConsistencyOrigin, string> = {
  analysis: "已确认解析",
  fact: "已确认事实",
  section: "另一小节",
};

export function WritingConsistencyPanel({ projectId }: { projectId: string }) {
  const navigate = useNavigation((state) => state.navigate);
  const query = useQuery(writingConsistencyOptions(projectId));
  const state = query.data;

  return (
    <Section
      title="全文一致性"
      description="程序维护台账，跨节核对人员、数字、名称和承诺口径；只核对已采用且未待复核的正文。"
      actions={
        <div className="flex items-center gap-2">
          {state && state.totalSections > 0 && (
            <Badge tone={state.issues.length ? "stale" : "done"}>
              {state.issues.length
                ? `${state.issues.length} 处冲突`
                : "未发现冲突"}
            </Badge>
          )}
          <Button
            size="sm"
            icon={RefreshCw}
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            重新核对
          </Button>
        </div>
      }
    >
      {query.isError ? (
        <Notice tone="failed" icon={TriangleAlert} title="无法核对全文一致性">
          <Button size="sm" onClick={() => void query.refetch()}>
            重试核对
          </Button>
        </Notice>
      ) : query.isPending ? (
        <p role="status">正在核对全文…</p>
      ) : !state || state.totalSections === 0 ? (
        <p className="text-fg-muted">确认目录后核对全文一致性。</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-fg-muted">
            已核对 {state.checkedSections}/{state.totalSections} 节 · 台账{" "}
            {state.ledger.length} 项
          </p>
          {state.issues.length > 0 && (
            <ul className="divide-y divide-line rounded-md border border-line">
              {state.issues.map((issue) => (
                <li key={issue.id} className="space-y-1 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-fg">
                      {issue.subject}
                    </span>
                    <Badge tone="stale">口径不一致</Badge>
                    <span className="text-xs text-fg-subtle">
                      {ORIGIN[issue.expectedOrigin]}
                    </span>
                  </div>
                  <p className="selectable text-sm text-fg-muted">
                    台账：{issue.expected}
                  </p>
                  <p className="selectable text-sm text-fg-muted">
                    正文：{issue.found}
                  </p>
                  <p className="selectable text-xs text-fg-subtle">
                    原文：{issue.excerpt}
                  </p>
                  <Button
                    size="sm"
                    icon={ArrowRight}
                    onClick={() =>
                      navigate({
                        name: "workbench",
                        projectId,
                        step: "writing",
                        chapterId: issue.chapterId,
                      })
                    }
                  >
                    定位到 {issue.number ? `${issue.number} ` : ""}
                    {issue.title}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <details>
            <summary className="cursor-pointer text-sm text-fg-muted">
              查看台账（{state.ledger.length} 项）
            </summary>
            {state.ledger.length === 0 ? (
              <p className="mt-2 text-sm text-fg-muted">
                暂无已确认的人员、数字、名称或承诺口径。
              </p>
            ) : (
              <table className="mt-3 w-full table-fixed border-collapse text-left text-sm">
                <thead className="bg-subtle text-xs text-fg-muted">
                  <tr className="h-8 border-b border-line">
                    <th className="w-28 px-3 font-medium">主体</th>
                    <th className="px-3 font-medium">已确认口径</th>
                    <th className="w-28 px-3 font-medium">来源</th>
                  </tr>
                </thead>
                <tbody>
                  {state.ledger.map((entry) => (
                    <tr
                      key={entry.subject}
                      className="border-b border-line last:border-b-0"
                    >
                      <td className="px-3 py-1.5 align-top">{entry.subject}</td>
                      <td className="selectable px-3 py-1.5 align-top">
                        {entry.expected}
                      </td>
                      <td className="px-3 py-1.5 align-top text-fg-muted">
                        {ORIGIN[entry.origin]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
        </div>
      )}
    </Section>
  );
}
