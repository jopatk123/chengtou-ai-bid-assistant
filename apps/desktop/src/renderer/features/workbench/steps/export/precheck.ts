import type { ExportKind, PrecheckIssue } from "../../../../queries/export";

/** 预检结果在当前导出类型下的处理：阻止、保留占位并列入清单、只记入清单。 */
export type IssueOutcome = "block" | "keep" | "note";

export function issueOutcome(
  issue: PrecheckIssue,
  kind: ExportKind,
): IssueOutcome {
  switch (issue.blocks) {
    case "always":
      return "block";
    case "final":
      return kind === "final" ? "block" : "keep";
    case "never":
      return "note";
  }
}

export function groupByOutcome(
  issues: PrecheckIssue[],
  kind: ExportKind,
): Record<IssueOutcome, PrecheckIssue[]> {
  const groups: Record<IssueOutcome, PrecheckIssue[]> = {
    block: [],
    keep: [],
    note: [],
  };
  for (const issue of issues) groups[issueOutcome(issue, kind)].push(issue);
  return groups;
}
