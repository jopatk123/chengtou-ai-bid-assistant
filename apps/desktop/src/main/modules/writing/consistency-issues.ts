import { createHash } from "node:crypto";
import type {
  ConsistencyIssue,
  ConsistencyLedgerEntry,
  ConsistencyOrigin,
} from "@chengtou/contracts";
import {
  findSubjectStatements,
  isConsistentStatement,
  type SubjectStatement,
} from "./consistency-statements";

export interface CheckedSection {
  chapterId: string;
  number: string;
  title: string;
  paragraphs: readonly string[];
}

function issue(
  section: CheckedSection,
  statement: SubjectStatement,
  expected: string,
  expectedOrigin: ConsistencyOrigin,
  expectedChapterId?: string,
): ConsistencyIssue {
  return {
    id: createHash("sha256")
      .update(
        [statement.subject, section.chapterId, expected, statement.value].join(
          "\u0000",
        ),
      )
      .digest("hex")
      .slice(0, 16),
    subject: statement.subject,
    expected,
    expectedOrigin,
    ...(expectedChapterId !== undefined && { expectedChapterId }),
    found: statement.value,
    chapterId: section.chapterId,
    number: section.number,
    title: section.title,
    excerpt: statement.excerpt,
  };
}

/**
 * 跨节核对（FR-WRT-08）：台账有该主体时与台账比对；台账缺该主体时，
 * 与写作树中最先出现的正文表述比对，冲突逐条定位到小节。纯函数，不读库。
 */
export function collectConsistencyIssues(
  sections: readonly CheckedSection[],
  ledger: readonly ConsistencyLedgerEntry[],
): ConsistencyIssue[] {
  const expected = new Map(ledger.map((entry) => [entry.subject, entry]));
  const references = new Map<string, { value: string; chapterId: string }>();
  const issues: ConsistencyIssue[] = [];
  for (const section of sections) {
    for (const statement of findSubjectStatements(section.paragraphs)) {
      const baseline = expected.get(statement.subject);
      if (baseline) {
        if (isConsistentStatement(baseline.expected, statement.value)) continue;
        issues.push(
          issue(section, statement, baseline.expected, baseline.origin),
        );
        continue;
      }
      const reference = references.get(statement.subject);
      if (!reference) {
        references.set(statement.subject, {
          value: statement.value,
          chapterId: section.chapterId,
        });
        continue;
      }
      if (isConsistentStatement(reference.value, statement.value)) continue;
      issues.push(
        issue(
          section,
          statement,
          reference.value,
          "section",
          reference.chapterId,
        ),
      );
    }
  }
  return issues;
}
