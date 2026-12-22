import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ConsistencyLedgerEntry,
  InfoField,
  PurchaserField,
  WritingConsistencyState,
} from "@chengtou/contracts";
import {
  confirmedAnalysis,
  lockedVersion,
  readAnalysisFromDatabase,
} from "../analysis/analysis-results";
import { readOutlineSelectionFromDatabase } from "../outline/outline-confirmation";
import { readServicePeriodFromDatabase } from "../facts/project-facts";
import { readSectionDraftFromDatabase } from "./section-draft";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import {
  collectConsistencyIssues,
  type CheckedSection,
} from "./consistency-issues";
import { consistencySubjects } from "./consistency-statements";

const subjectNames = new Set(
  consistencySubjects.map(({ subject }) => subject as string),
);

function analysisLedger(db: DatabaseSync): ConsistencyLedgerEntry[] {
  const entries = new Map<string, ConsistencyLedgerEntry>();
  for (const key of ["projectInfo", "partAInfo"] as const) {
    const { result } = readAnalysisFromDatabase<(InfoField | PurchaserField)[]>(
      db,
      key,
    );
    if (!result || result.error) continue;
    for (const field of result.payload ?? []) {
      const value = typeof field?.value === "string" ? field.value.trim() : "";
      if (!value || !subjectNames.has(field.label) || entries.has(field.label))
        continue;
      entries.set(field.label, {
        subject: field.label,
        expected: value,
        origin: "analysis",
      });
    }
  }
  return [...entries.values()];
}

/** 台账与参与核对的正文；目录未确认时为空。 */
export interface ConsistencyScope {
  ledger: ConsistencyLedgerEntry[];
  sections: CheckedSection[];
  /** 写作树中的叶子小节数。 */
  totalSections: number;
}

/**
 * 一致性台账与参与核对的正文（FR-WRT-08）。台账只取已确认解析和已确认服务期限；
 * 只取已采用且未待复核的正文。判定口径见 `consistency-statements.ts`。
 * Requires the caller's transaction.
 */
export function readConsistencyScopeFromDatabase(
  db: DatabaseSync,
): ConsistencyScope | null {
  const outline = readOutlineSelectionFromDatabase(db);
  if (!outline.confirmation) return null;
  const period = readServicePeriodFromDatabase(db);
  const tree = readWritingOutlineFromDatabase(db, outline);
  const leaves = tree.filter(({ isLeaf }) => isLeaf);
  const scope = lockedVersion(db);
  const ledger =
    scope !== null && confirmedAnalysis(db, scope) !== undefined
      ? analysisLedger(db)
      : [];
  if (period.confirmation && !period.needsReview)
    ledger.push({
      subject: "服务期限",
      expected: period.confirmation.fact.value,
      origin: "fact",
    });
  const sections: CheckedSection[] = [];
  for (const node of leaves) {
    const draft = readSectionDraftFromDatabase(
      db,
      node.id,
      outline,
      period,
      tree,
    );
    if (!draft.adopted || draft.adoptedNeedsReview) continue;
    sections.push({
      chapterId: node.id,
      number: node.number,
      title: node.title,
      paragraphs: draft.adopted.body.paragraphs,
    });
  }
  return { ledger, sections, totalSections: leaves.length };
}

/** 一致性台账与跨节核对结果；判定口径见 `consistency-statements.ts`。 */
export function readWritingConsistencyFromDatabase(
  db: DatabaseSync,
): WritingConsistencyState {
  const scope = readConsistencyScopeFromDatabase(db);
  if (!scope)
    return {
      ledger: [],
      issues: [],
      checkedSections: 0,
      totalSections: 0,
    };
  return {
    ledger: scope.ledger,
    issues: collectConsistencyIssues(scope.sections, scope.ledger),
    checkedSections: scope.sections.length,
    totalSections: scope.totalSections,
  };
}

export function readWritingConsistency(
  folder: string,
): WritingConsistencyState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readWritingConsistencyFromDatabase(db);
  } finally {
    db.close();
  }
}
