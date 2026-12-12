import { headingCandidates, recordScopeCandidates } from "./bid-scopes";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizedMarkdown } from "./normalized-markdown";
import { extractSourceBlocks } from "./infra/content/source-blocks";
import {
  SOURCE_ERROR,
  conversionErrorMessage,
  emptySourceMessage,
  sourceKindOf,
} from "./source-format";

/** 读不到原件（被移走、权限、介质不可见）时的提示，和格式错误分开说。 */
function readFailureMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? "";
  if (code === "ENOENT") return SOURCE_ERROR.missing;
  if (code === "EACCES" || code === "EPERM") return SOURCE_ERROR.unreadable;
  return SOURCE_ERROR.missing;
}

export async function convertSource(folder: string, id: string) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000");
    const row = db
      .prepare("SELECT stored_path, generation FROM source_file WHERE id=?")
      .get(id);
    if (!row || !/^[a-f0-9-]{36}$/.test(id))
      throw new Error("源文件记录不存在");
    if (row.generation) return;
    const stored = String(row.stored_path);
    const kind = sourceKindOf(stored);
    let blocks;
    let failure: string | undefined;
    if (!kind) failure = SOURCE_ERROR.unsupported;
    else {
      try {
        blocks = await extractSourceBlocks(
          kind,
          readFileSync(join(folder, stored)),
        );
        if (!blocks.length) {
          failure = emptySourceMessage(kind);
          blocks = undefined;
        }
      } catch (error) {
        // 读文件失败带 fs 错误码；解析库的异常没有，按格式翻成对应提示。
        failure = (error as { code?: string })?.code
          ? readFailureMessage(error)
          : conversionErrorMessage(kind, error);
        blocks = undefined;
      }
    }
    if (!blocks) {
      db.prepare(
        "UPDATE source_file SET conversion_error=? WHERE id=? AND generation=0",
      ).run(failure ?? SOURCE_ERROR.unsupported, id);
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !db.prepare("SELECT generation FROM source_file WHERE id=?").get(id)
          ?.generation
      ) {
        const dir = join(folder, "sources/normalized", id);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "1.md.tmp"), normalizedMarkdown(blocks));
        renameSync(join(dir, "1.md.tmp"), join(dir, "1.md"));
        const insert = db.prepare("INSERT INTO source_block VALUES (?,1,?,?)");
        for (const block of blocks)
          insert.run(id, block.ordinal, JSON.stringify(block));
        recordScopeCandidates(db, id, 1, headingCandidates(blocks));
        db.prepare(
          "UPDATE source_file SET generation=1,conversion_error=NULL WHERE id=?",
        ).run(id);
        db.prepare("UPDATE project SET updated_at=?").run(
          new Date().toISOString(),
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
