import {
  headingCandidates,
  recordScopeCandidates,
} from "../project/bid-scopes";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizedMarkdown } from "../analysis/normalized-markdown";
import { extractSourceBlocks } from "../../infra/content/source-blocks";
import {
  SOURCE_ERROR,
  copyErrorMessage,
  conversionErrorMessage,
  emptySourceMessage,
  sourceKindOf,
} from "./source-format";

export async function convertSource(folder: string, id: string) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000");
    const row = db
      .prepare(
        "SELECT stored_path, generation FROM source_file WHERE id=? AND removed_at IS NULL",
      )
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
      let bytes: Buffer | undefined;
      try {
        bytes = readFileSync(join(folder, stored));
      } catch (error) {
        failure = copyErrorMessage(error);
      }
      if (bytes) {
        try {
          blocks = await extractSourceBlocks(kind, bytes);
          if (!blocks.length) {
            failure = emptySourceMessage(kind);
            blocks = undefined;
          }
        } catch (error) {
          // PDF 的 PasswordException 也带数字 code，不能据此判断为文件丢失。
          failure = conversionErrorMessage(kind, error);
        }
      }
    }
    if (!blocks) {
      db.prepare(
        "UPDATE source_file SET conversion_error=? WHERE id=? AND generation=0 AND removed_at IS NULL",
      ).run(failure ?? SOURCE_ERROR.unsupported, id);
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        db
          .prepare(
            "SELECT generation FROM source_file WHERE id=? AND removed_at IS NULL",
          )
          .get(id)?.generation === 0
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
