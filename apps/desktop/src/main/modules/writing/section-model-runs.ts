import type {
  SectionModelRunFailure,
  SectionModelTask,
} from "@chengtou/contracts";
import { factRefsAreCurrent } from "./section-fact-refs";
import { knowledgeRefsAreCurrent } from "./section-knowledge-refs";
import type { DatabaseSync } from "node:sqlite";
import {
  createModelRunStore,
  type ModelCandidateBody,
  type ModelRunFinish as ModelRunFinishOf,
  type ModelRunStart,
} from "./model-run-store";

const store = createModelRunStore<SectionModelRunFailure>("section_model_run");

export type { ModelCandidateBody, ModelRunStart };
export type ModelRunFinish = ModelRunFinishOf<SectionModelRunFailure>;

export function readModelRun(db: DatabaseSync, chapterId: string, id: string) {
  const row = store.readRow(db, chapterId, id);
  return row ? store.summary(row) : null;
}

export function latestModelRun(db: DatabaseSync, chapterId: string) {
  const row = store.latestRow(db, chapterId);
  return row ? store.summary(row) : null;
}

export function listModelRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): SectionModelTask[] {
  return store.recentRows(db).map((row) => ({
    ...store.summary(row),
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

export function latestModelCandidate(db: DatabaseSync, chapterId: string) {
  const row = db
    .prepare(
      "SELECT id,input_key,plan_id,model,finished_at,body_json FROM section_model_run WHERE chapter_id=? AND status='completed' ORDER BY sequence DESC LIMIT 1",
    )
    .get(chapterId);
  if (!row) return null;
  // 记录事实引用之前生成的候选没有这一项，按没有引用事实处理。
  const body = JSON.parse(String(row.body_json)) as ModelCandidateBody;
  return {
    id: String(row.id),
    inputKey: String(row.input_key),
    planId: String(row.plan_id),
    model: String(row.model),
    savedAt: String(row.finished_at),
    body: { ...body, facts: body.facts ?? [] },
  };
}

export function modelCandidateIsCurrent(
  db: DatabaseSync,
  candidate: ReturnType<typeof latestModelCandidate>,
  inputKey: string,
) {
  return (
    candidate !== null &&
    candidate.inputKey === inputKey &&
    factRefsAreCurrent(db, candidate.body.facts) &&
    knowledgeRefsAreCurrent(db, candidate.body.knowledge ?? [])
  );
}

export const hasRunningModelRun = store.hasRunning;
export const finishModelRun = store.finish;
export const abandonedModelRuns = store.abandoned;
export const interruptAbandonedModelRuns = store.interruptAbandoned;
export const dismissFinishedModelRuns = store.dismissFinished;
export const interruptRunningModelRuns = store.interruptRunning;

/** The caller uses an immediate transaction so the reviewed input and run agree. */
export function insertModelRun(db: DatabaseSync, run: ModelRunStart): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO section_model_run
       (id,chapter_id,plan_id,input_key,request_key,worker_id,worker_pid,expires_at,status,model,request_json,started_at)
       VALUES(?,?,?,?,?,?,?,?,'running',?,?,?)`,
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
        run.requestJson,
        run.startedAt,
      ).changes === 1
  );
}
