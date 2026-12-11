import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  OutlineReviewIssue,
  OutlineReviewState,
  SaveOutlineReviewDispositionRequest,
  TechnicalScores,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { findOutlineReviewIssues } from "./outline-review-checks";
import { readWritingOutlineFromDatabase } from "./writing-outline";

const MAX_REASON_LENGTH = 200;

function reviewFromDatabase(db: DatabaseSync): OutlineReviewState {
  const outline = readOutlineSelectionFromDatabase(db);
  const confirmation = outline.confirmation;
  if (!confirmation) return { status: "outline_required", issues: [] };
  const nodes = readWritingOutlineFromDatabase(db, outline);
  if (outline.needsReview || nodes.some(({ needsReview }) => needsReview))
    return { status: "stale", issues: [] };

  const scores = readAnalysisFromDatabase<TechnicalScores>(
    db,
    "techRequirements",
  );
  const scoreNames = new Map(
    (scores.result?.payload?.items ?? []).map(
      ({ id, name }) => [id, name] as const,
    ),
  );
  const findings = findOutlineReviewIssues({
    nodes,
    coverage: confirmation.snapshot.coverage,
    scoreNames,
  });
  const handled = new Map(
    db
      .prepare(
        "SELECT issue_id,disposition,reason,handled_at FROM outline_review_disposition",
      )
      .all()
      .map((row) => [
        String(row.issue_id),
        {
          disposition: String(row.disposition),
          reason: row.reason === null ? null : String(row.reason),
          handledAt: String(row.handled_at),
        },
      ]),
  );
  return {
    status: "ready",
    issues: findings.map((issue): OutlineReviewIssue => {
      const row = handled.get(issue.id);
      if (!row) return issue;
      return {
        ...issue,
        disposition: row.disposition === "adopted" ? "adopted" : "ignored",
        ...(row.reason !== null && { ignoreReason: row.reason }),
        handledAt: row.handledAt,
      };
    }),
  };
}

export function readOutlineReview(folder: string): OutlineReviewState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return reviewFromDatabase(db);
  } finally {
    db.close();
  }
}

export function saveOutlineReviewDisposition(
  folder: string,
  request: SaveOutlineReviewDispositionRequest,
): OutlineReviewState {
  const { issueId, disposition } = request ?? {};
  if (
    typeof issueId !== "string" ||
    !issueId ||
    (disposition !== "open" &&
      disposition !== "adopted" &&
      disposition !== "ignored")
  )
    throw new Error("审核意见处理请求无效。");
  const reason =
    disposition === "ignored" ? (request.reason ?? "").trim() : undefined;
  if (disposition === "ignored" && !reason)
    throw new Error("忽略审核意见时须填写理由。");
  if (reason && reason.length > MAX_REASON_LENGTH)
    throw new Error("忽略理由请控制在 " + MAX_REASON_LENGTH + " 个字符内。");

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const state = reviewFromDatabase(db);
    if (state.status !== "ready")
      throw new Error("目录依据已变化，请重新审核后再处理意见。");
    const issue = state.issues.find(({ id }) => id === issueId);
    if (!issue) throw new Error("该审核意见已不适用，请重新审核。");
    if (
      issue.disposition === disposition &&
      (issue.ignoreReason ?? null) === (reason ?? null)
    ) {
      db.exec("COMMIT");
      return state;
    }

    if (disposition === "open") {
      db.prepare("DELETE FROM outline_review_disposition WHERE issue_id=?").run(
        issueId,
      );
    } else {
      db.prepare(
        `INSERT INTO outline_review_disposition (issue_id,disposition,reason,handled_at)
          VALUES (?,?,?,?)
          ON CONFLICT(issue_id) DO UPDATE SET
            disposition=excluded.disposition,
            reason=excluded.reason,
            handled_at=excluded.handled_at`,
      ).run(issueId, disposition, reason ?? null, new Date().toISOString());
    }
    // 已消失的意见在下一次处理时清理，避免旧记录长期堆积；读取路径不写库。
    const ids = state.issues.map(({ id }) => id);
    if (ids.length) {
      db.prepare(
        `DELETE FROM outline_review_disposition
          WHERE issue_id NOT IN (${ids.map(() => "?").join(",")})`,
      ).run(...ids);
    } else {
      db.exec("DELETE FROM outline_review_disposition");
    }
    db.prepare("UPDATE project SET updated_at=?").run(new Date().toISOString());
    db.exec("COMMIT");
    return reviewFromDatabase(db);
  } finally {
    db.close();
  }
}
