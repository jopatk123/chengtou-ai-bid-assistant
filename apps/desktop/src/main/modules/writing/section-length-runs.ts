import type {
  SectionLengthDirection,
  SectionLengthRunFailure,
  SectionLengthRunSummary,
  SectionLengthTask,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import {
  createModelRunStore,
  type ModelCandidateBody,
  type ModelRunFinish,
  type ModelRunStart,
} from "./model-run-store";

type Row = Record<string, SQLOutputValue>;

const store = createModelRunStore<SectionLengthRunFailure>(
  "section_length_run",
  "direction,target_words,current_words",
);

export type LengthRunStart = ModelRunStart & {
  direction: SectionLengthDirection;
  targetWords: number;
  currentWords: number;
};
export type LengthRunFinish = ModelRunFinish<SectionLengthRunFailure>;

function summary(row: Row): SectionLengthRunSummary {
  return {
    ...store.summary(row),
    direction: row.direction as SectionLengthDirection,
    targetWords: Number(row.target_words),
    currentWords: Number(row.current_words),
  };
}

export function readLengthRun(db: DatabaseSync, chapterId: string, id: string) {
  const row = store.readRow(db, chapterId, id);
  return row ? summary(row) : null;
}

export function latestLengthRun(db: DatabaseSync, chapterId: string) {
  const row = store.latestRow(db, chapterId);
  return row ? summary(row) : null;
}

export function listLengthRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): SectionLengthTask[] {
  return store.recentRows(db).map((row) => ({
    ...summary(row),
    projectId: project.id,
    projectName: project.name,
    chapterId: String(row.chapter_id),
    chapterTitle:
      typeof row.chapter_title === "string"
        ? row.chapter_title
        : "技术写作小节",
    ...(typeof row.dismissed_at === "string" && {
      dismissedAt: row.dismissed_at,
    }),
  }));
}

export function latestLengthCandidate(db: DatabaseSync, chapterId: string) {
  const row = db
    .prepare(
      `SELECT id,input_key,plan_id,model,finished_at,body_json,direction,target_words,current_words
       FROM section_length_run WHERE chapter_id=? AND status='completed' ORDER BY sequence DESC LIMIT 1`,
    )
    .get(chapterId);
  if (!row) return null;
  const body = JSON.parse(String(row.body_json)) as ModelCandidateBody;
  return {
    id: String(row.id),
    inputKey: String(row.input_key),
    planId: String(row.plan_id),
    model: String(row.model),
    savedAt: String(row.finished_at),
    direction: row.direction as SectionLengthDirection,
    targetWords: Number(row.target_words),
    currentWords: Number(row.current_words),
    body: { ...body, facts: body.facts ?? [] },
  };
}

export const hasRunningLengthRun = store.hasRunning;
export const finishLengthRun = store.finish;
export const abandonedLengthRuns = store.abandoned;
export const interruptAbandonedLengthRuns = store.interruptAbandoned;
export const dismissFinishedLengthRuns = store.dismissFinished;
export const interruptRunningLengthRuns = store.interruptRunning;

/** The caller uses an immediate transaction so the reviewed input and run agree. */
export function insertLengthRun(
  db: DatabaseSync,
  run: LengthRunStart,
): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO section_length_run
       (id,chapter_id,plan_id,input_key,request_key,worker_id,worker_pid,expires_at,status,model,direction,target_words,current_words,request_json,started_at)
       VALUES(?,?,?,?,?,?,?,?,'running',?,?,?,?,?,?)`,
      )
      .run(
        run.id,
        run.chapterId,
        run.planId,
        run.inputKey,
        run.requestKey,
        run.workerId,
        run.workerPid,
        run.expiresAt,
        run.model,
        run.direction,
        run.targetWords,
        run.currentWords,
        run.requestJson,
        run.startedAt,
      ).changes === 1
  );
}
