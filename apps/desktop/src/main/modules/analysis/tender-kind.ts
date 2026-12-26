import type { DatabaseSync } from "node:sqlite";
import {
  detectTenderKind,
  type TenderKind,
  type WorkingCopy,
} from "@chengtou/contracts";
import { listSources } from "../ingest/project-sources";
import { lockedVersion } from "./analysis-results";

export function readLockedCopy(db: DatabaseSync): WorkingCopy | null {
  const scope = lockedVersion(db);
  if (!scope) return null;
  const raw = db
    .prepare("SELECT payload_json FROM scope_version WHERE version=?")
    .get(scope)?.payload_json;
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as WorkingCopy;
  } catch {
    return null;
  }
}

/** 已锁定范围优先；尚未锁定时用已导入招标原件判断。 */
export function tenderKindFromDatabase(db: DatabaseSync): TenderKind {
  const copy = readLockedCopy(db);
  const texts = copy
    ? copy.files.flatMap((file) => file.blocks.map((block) => block.text))
    : listSources(db)
        .filter((file) => file.role === "tender")
        .flatMap((file) => file.blocks.map((block) => block.text));
  return detectTenderKind(texts);
}
