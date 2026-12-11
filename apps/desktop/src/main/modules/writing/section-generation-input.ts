import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  SectionPlanInput,
  SectionWritingContext,
  WorkingCopy,
} from "@chengtou/contracts";
import { readSectionWritingContextFromDatabase } from "./section-context";
import { readLatestSectionPlanFromDatabase } from "./section-plan";
import {
  collectSectionSourceExcerpts,
  type SectionSourceExcerpt,
} from "./section-source-excerpts";

type Evidence = Extract<SectionWritingContext, { status: "ready" }>;
type UnavailableEvidence = Exclude<SectionWritingContext, { status: "ready" }>;

export type SectionGenerationInput =
  | UnavailableEvidence
  | {
      status:
        | "plan_required"
        | "plan_stale"
        | "source_excerpt_unavailable"
        | "source_excerpt_limit";
    }
  | {
      status: "ready";
      inputKey: string;
      evidence: Evidence;
      excerpts: SectionSourceExcerpt[];
      plan: { id: string; fields: SectionPlanInput };
    };

/** Requires the caller's transaction so the evidence and saved plan share one snapshot. */
export function readSectionGenerationInputFromDatabase(
  db: DatabaseSync,
  chapterId: string,
): SectionGenerationInput {
  const evidence = readSectionWritingContextFromDatabase(db, chapterId);
  if (evidence.status !== "ready") return evidence;

  const saved = readLatestSectionPlanFromDatabase(db, chapterId);
  if (!saved) return { status: "plan_required" };
  if (saved.basisKey !== evidence.basisKey) return { status: "plan_stale" };

  const locked = db
    .prepare("SELECT payload_json FROM scope_version WHERE version=?")
    .get(evidence.versions.scope);
  if (typeof locked?.payload_json !== "string")
    return { status: "source_excerpt_unavailable" };
  let source: ReturnType<typeof collectSectionSourceExcerpts>;
  try {
    source = collectSectionSourceExcerpts(
      JSON.parse(locked.payload_json) as WorkingCopy,
      evidence,
    );
  } catch {
    return { status: "source_excerpt_unavailable" };
  }
  if (source.status !== "ready") return source;

  // Evidence and plan IDs refer to immutable versions. A later writer must
  // compare this key to a fresh read before accepting a result.
  const inputKey = createHash("sha256")
    .update(
      JSON.stringify([
        "section-generation-input:v2",
        evidence.basisKey,
        saved.id,
        source.excerpts,
      ]),
    )
    .digest("hex");
  return {
    status: "ready",
    inputKey,
    evidence,
    excerpts: source.excerpts,
    plan: { id: saved.id, fields: saved.plan },
  };
}

/** Local, read-only assembly. Does not contact a model or persist any output. */
export function readSectionGenerationInput(
  folder: string,
  chapterId: string,
): SectionGenerationInput {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readSectionGenerationInputFromDatabase(db, chapterId);
  } finally {
    db.close();
  }
}
