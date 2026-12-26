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

function textsOf(
  files:
    | readonly { blocks?: readonly { text?: string }[] | undefined }[]
    | undefined,
): string[] {
  return (files ?? []).flatMap((file) =>
    (file.blocks ?? []).map((block) => block.text ?? ""),
  );
}

/** 已锁定范围优先；payload 缺 files 或尚未锁定时，用已导入招标原件判断。 */
export function tenderKindFromDatabase(db: DatabaseSync): TenderKind {
  const copy = readLockedCopy(db);
  const texts = Array.isArray(copy?.files)
    ? textsOf(copy.files)
    : textsOf(
        listSources(db)
          .filter((file) => file.role === "tender")
          .map((file) => ({ blocks: file.blocks })),
      );
  return detectTenderKind(texts);
}
