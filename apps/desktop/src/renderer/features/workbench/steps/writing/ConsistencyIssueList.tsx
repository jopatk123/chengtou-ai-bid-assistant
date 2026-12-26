import type {
  ConsistencyIssue,
  ConsistencyOrigin,
  TenderKind,
} from "@chengtou/contracts";
import { periodSubjectLabel } from "@chengtou/contracts";
import { ArrowRight } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";

export const ORIGIN: Record<ConsistencyOrigin, string> = {
  analysis: "已确认解析",
  fact: "已确认事实",
  section: "另一小节",
};

/** 冲突条目列表；程序核对与模型识别共用同一套展示，来源由 `source` 标出。 */
export function ConsistencyIssueList({
  issues,
  source,
  tenderKind = "service",
  onOpen,
}: {
  issues: ConsistencyIssue[];
  source?: string;
  tenderKind?: TenderKind;
  onOpen: (issue: ConsistencyIssue) => void;
}) {
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {issues.map((issue) => (
        <li key={issue.id} className="space-y-1 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-fg">
              {periodSubjectLabel(tenderKind, issue.subject)}
            </span>
            <Badge tone="stale">口径不一致</Badge>
            {source && <Badge tone="accent">{source}</Badge>}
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
          <Button size="sm" icon={ArrowRight} onClick={() => onOpen(issue)}>
            定位到 {issue.number ? `${issue.number} ` : ""}
            {issue.title}
          </Button>
        </li>
      ))}
    </ul>
  );
}
