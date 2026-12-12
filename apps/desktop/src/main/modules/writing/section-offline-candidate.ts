import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { readSectionGenerationInputFromDatabase } from "./section-generation-input";
import {
  previewOfflineSectionDraft,
  type OfflineSectionPreview,
} from "./section-offline-preview";

type Preview = Extract<OfflineSectionPreview, { status: "ready" }>;
type Body = Pick<Preview, "html" | "citations">;
type Failure = Exclude<OfflineSectionPreview, { status: "ready" }>;
export type OfflineSectionCandidate = Body & {
  id: string;
  parentId: string | null;
  chapterId: string;
  inputKey: string;
  planVersion: string;
  savedAt: string;
  origin: "offline_simulation";
};

type CandidateDbRow = Record<string, SQLOutputValue>;

function latest(
  db: DatabaseSync,
  chapterId: string,
): CandidateDbRow | undefined {
  return db
    .prepare(
      "SELECT * FROM section_offline_candidate WHERE chapter_id=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(chapterId);
}

function candidate(row: CandidateDbRow): OfflineSectionCandidate {
  const { html, citations } = JSON.parse(String(row.body_json)) as Body;
  return {
    id: String(row.id),
    parentId: typeof row.parent_id === "string" ? row.parent_id : null,
    chapterId: String(row.chapter_id),
    inputKey: String(row.input_key),
    planVersion: String(row.plan_id),
    savedAt: String(row.saved_at),
    origin: "offline_simulation",
    html,
    citations,
  };
}

export function readOfflineSectionCandidate(
  folder: string,
  chapterId: string,
  candidateId?: string,
) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const input = readSectionGenerationInputFromDatabase(db, chapterId, {
      includeContextMaterials: false,
    });
    const current = latest(db, chapterId);
    const row =
      candidateId === undefined || candidateId === current?.id
        ? current
        : db
            .prepare(
              "SELECT * FROM section_offline_candidate WHERE chapter_id=? AND id=?",
            )
            .get(chapterId, candidateId);
    return {
      input:
        input.status === "ready"
          ? { status: input.status, inputKey: input.inputKey }
          : input,
      candidate: row ? candidate(row) : null,
      isLatest: row !== undefined && row.id === current?.id,
      needsReview:
        row !== undefined &&
        (input.status !== "ready" || input.inputKey !== row.input_key),
    };
  } finally {
    db.close();
  }
}

export async function generateAndSaveOfflineSectionCandidate(
  folder: string,
  chapterId: string,
  request: { inputKey: string; expectedCandidateId: string | null },
  localSimulator: Parameters<typeof previewOfflineSectionDraft>[3],
): Promise<
  | Failure
  | { status: "candidate_changed" }
  | { status: "saved"; candidate: OfflineSectionCandidate }
> {
  const preview = await previewOfflineSectionDraft(
    folder,
    chapterId,
    request.inputKey,
    localSimulator,
  );
  if (preview.status !== "ready") return preview;

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const input = readSectionGenerationInputFromDatabase(db, chapterId, {
      includeContextMaterials: false,
    });
    if (
      input.status !== "ready" ||
      input.inputKey !== preview.inputKey ||
      input.plan.id !== preview.planVersion
    )
      return { status: "input_changed" };
    const previous = latest(db, chapterId);
    const parentId = previous ? String(previous.id) : null;
    if (parentId !== request.expectedCandidateId)
      return { status: "candidate_changed" };

    const content = { html: preview.html, citations: preview.citations };
    const serialized = JSON.stringify(content);
    if (
      previous &&
      previous.input_key === input.inputKey &&
      previous.body_json === serialized
    ) {
      db.exec("COMMIT");
      return { status: "saved", candidate: candidate(previous) };
    }
    const id = randomUUID();
    const savedAt = new Date().toISOString();
    const { outlineConfirmation, servicePeriodConfirmation } =
      input.evidence.versions;
    db.prepare(
      `INSERT INTO section_offline_candidate
      (id,chapter_id,parent_id,plan_id,outline_confirmation_id,fact_confirmation_id,input_key,body_json,saved_at)
      VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      chapterId,
      parentId,
      input.plan.id,
      outlineConfirmation,
      servicePeriodConfirmation,
      input.inputKey,
      serialized,
      savedAt,
    );
    db.prepare("UPDATE project SET updated_at=?").run(savedAt);
    db.exec("COMMIT");
    return {
      status: "saved",
      candidate: {
        id,
        parentId,
        chapterId,
        inputKey: input.inputKey,
        planVersion: input.plan.id,
        savedAt,
        origin: "offline_simulation",
        ...content,
      },
    };
  } finally {
    db.close();
  }
}
