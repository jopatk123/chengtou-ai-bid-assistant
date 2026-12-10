import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AdoptedSectionDraft,
  SectionDraftCandidate,
  SectionDraftReview,
  SectionDraftState,
} from "@chengtou/contracts";
import { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import { readServicePeriodFromDatabase } from "./project-facts";

const recipe = "local_service_period:v1";

function reviewSection(
  db: DatabaseSync,
  chapterId: string,
  outline = readOutlineSelectionFromDatabase(db),
  currentPeriod?: ReturnType<typeof readServicePeriodFromDatabase>,
) {
  if (!outline.confirmation || outline.needsReview)
    return { status: "outline_required" } as const;
  const chapter = outline.confirmation.snapshot.chapters.find(
    ({ id }) => id === chapterId,
  );
  if (!chapter) return { status: "chapter_excluded" } as const;
  const period = currentPeriod ?? readServicePeriodFromDatabase(db, outline);
  if (!period.confirmation || period.needsReview)
    return { status: "fact_required" } as const;
  const basisKey = createHash("sha256")
    .update(
      JSON.stringify([
        recipe,
        outline.confirmation.id,
        period.confirmation.id,
        chapterId,
      ]),
    )
    .digest("hex");
  return {
    status: "ready",
    basisKey,
    chapterTitle: chapter.title,
    outlineConfirmationId: outline.confirmation.id,
    period: period.confirmation,
  } as const;
}

function latestCandidate(
  db: DatabaseSync,
  chapterId: string,
  basisKey?: string,
) {
  const row = basisKey
    ? db
        .prepare(
          "SELECT basis_key, content_json FROM section_candidate WHERE chapter_id=? AND basis_key=?",
        )
        .get(chapterId, basisKey)
    : db
        .prepare(
          "SELECT basis_key, content_json FROM section_candidate WHERE chapter_id=? ORDER BY sequence DESC LIMIT 1",
        )
        .get(chapterId);
  if (!row) return null;
  return {
    basisKey: String(row.basis_key),
    candidate: JSON.parse(String(row.content_json)) as SectionDraftCandidate,
  };
}

function latestAdoption(db: DatabaseSync, chapterId: string) {
  const row = db
    .prepare(
      "SELECT a.id, a.adopted_at, c.basis_key, c.content_json FROM section_adoption a JOIN section_candidate c ON c.id=a.candidate_id WHERE c.chapter_id=? ORDER BY a.sequence DESC LIMIT 1",
    )
    .get(chapterId);
  if (!row) return null;
  const adopted: AdoptedSectionDraft = {
    id: String(row.id),
    adoptedAt: String(row.adopted_at),
    candidate: JSON.parse(String(row.content_json)) as SectionDraftCandidate,
  };
  return { basisKey: String(row.basis_key), adopted };
}

function checkChapterId(chapterId: string) {
  if (
    typeof chapterId !== "string" ||
    chapterId.length === 0 ||
    chapterId.length > 512
  )
    throw new Error("章节编号无效。");
}

export function readSectionDraftFromDatabase(
  db: DatabaseSync,
  chapterId: string,
  outline?: ReturnType<typeof readOutlineSelectionFromDatabase>,
  period?: ReturnType<typeof readServicePeriodFromDatabase>,
): SectionDraftState {
  checkChapterId(chapterId);
  const current = reviewSection(db, chapterId, outline, period);
  const review: SectionDraftReview =
    current.status === "ready"
      ? {
          status: "ready",
          basisKey: current.basisKey,
          chapterTitle: current.chapterTitle,
        }
      : { status: current.status };
  const key = review.status === "ready" ? review.basisKey : undefined;
  const candidate =
    (key ? latestCandidate(db, chapterId, key) : null) ??
    latestCandidate(db, chapterId);
  const adopted = latestAdoption(db, chapterId);
  return {
    review,
    candidate: candidate?.candidate ?? null,
    adopted: adopted?.adopted ?? null,
    candidateNeedsReview: candidate !== null && candidate.basisKey !== key,
    adoptedNeedsReview: adopted !== null && adopted.basisKey !== key,
  };
}

export function readSectionDraft(
  folder: string,
  chapterId: string,
): SectionDraftState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readSectionDraftFromDatabase(db, chapterId);
  } finally {
    db.close();
  }
}

export function generateSectionCandidate(
  folder: string,
  chapterId: string,
  basisKey: string,
): SectionDraftCandidate {
  checkChapterId(chapterId);
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = reviewSection(db, chapterId);
    if (current.status !== "ready" || current.basisKey !== basisKey)
      throw new Error("章节、目录或服务期限已变化，请重新核对。");
    const existing = latestCandidate(db, chapterId, basisKey);
    if (existing) {
      db.exec("COMMIT");
      return existing.candidate;
    }
    const { value, source } = current.period.fact;
    // Keep canonical body blocks as text; never parse fact contents as markup.
    const candidate: SectionDraftCandidate = {
      id: randomUUID(),
      chapterId,
      chapterTitle: current.chapterTitle,
      origin: "local_service_period",
      outlineConfirmationId: current.outlineConfirmationId,
      factConfirmationId: current.period.id,
      paragraphs: ["本项目服务期限：" + value],
      source,
      createdAt: new Date().toISOString(),
    };
    db.prepare(
      "INSERT INTO section_candidate (id,chapter_id,outline_confirmation_id,fact_confirmation_id,basis_key,content_json,created_at) VALUES (?,?,?,?,?,?,?)",
    ).run(
      candidate.id,
      chapterId,
      candidate.outlineConfirmationId,
      candidate.factConfirmationId,
      basisKey,
      JSON.stringify(candidate),
      candidate.createdAt,
    );
    db.prepare("UPDATE project SET updated_at=?").run(candidate.createdAt);
    db.exec("COMMIT");
    return candidate;
  } finally {
    db.close();
  }
}

export function adoptSectionCandidate(
  folder: string,
  chapterId: string,
  candidateId: string,
): AdoptedSectionDraft {
  checkChapterId(chapterId);
  if (typeof candidateId !== "string" || !/^[a-f0-9-]{36}$/.test(candidateId))
    throw new Error("正文候选编号无效。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = reviewSection(db, chapterId);
    const usable =
      current.status === "ready"
        ? latestCandidate(db, chapterId, current.basisKey)
        : null;
    if (!usable || usable.candidate.id !== candidateId)
      throw new Error("候选不属于当前章节及依赖版本，请重新生成并核对。");
    const latest = latestAdoption(db, chapterId);
    if (latest?.adopted.candidate.id === candidateId) {
      db.exec("COMMIT");
      return latest.adopted;
    }
    const id = randomUUID();
    const adoptedAt = new Date().toISOString();
    db.prepare(
      "INSERT INTO section_adoption (id,candidate_id,adopted_at) VALUES (?,?,?)",
    ).run(id, candidateId, adoptedAt);
    db.prepare("UPDATE project SET updated_at=?").run(adoptedAt);
    db.exec("COMMIT");
    return { id, adoptedAt, candidate: usable.candidate };
  } finally {
    db.close();
  }
}

export function readWritingProgress(
  db: DatabaseSync,
  outline: ReturnType<typeof readOutlineSelectionFromDatabase>,
  period: ReturnType<typeof readServicePeriodFromDatabase>,
): "not_started" | "in_progress" | "stale" {
  if (!outline.confirmation) return "not_started";
  const chapters = JSON.stringify(
    outline.confirmation.snapshot.chapters.map(({ id }) => id),
  );
  const rows = db
    .prepare(
      `SELECT c.chapter_id,
      MAX(CASE WHEN c.outline_confirmation_id=? AND c.fact_confirmation_id=? THEN 1 ELSE 0 END) AS current_candidate,
      MAX(CASE WHEN a.sequence IS NOT NULL THEN 1 ELSE 0 END) AS has_adopted,
      MAX(CASE WHEN a.sequence IS NOT NULL AND c.outline_confirmation_id=? AND c.fact_confirmation_id=? THEN 1 ELSE 0 END) AS current_adopted
     FROM section_candidate c LEFT JOIN section_adoption a ON a.candidate_id=c.id
     WHERE c.chapter_id IN (SELECT value FROM json_each(?))
     GROUP BY c.chapter_id`,
    )
    .all(
      outline.confirmation.id,
      period.confirmation?.id ?? null,
      outline.confirmation.id,
      period.confirmation?.id ?? null,
      chapters,
    );
  if (rows.length === 0) return "not_started";
  if (
    outline.needsReview ||
    period.needsReview ||
    rows.some(
      (row) =>
        !row.current_candidate || (row.has_adopted && !row.current_adopted),
    )
  )
    return "stale";
  return "in_progress";
}
