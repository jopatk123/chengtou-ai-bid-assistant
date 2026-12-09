import { headingCandidates, recordScopeCandidates } from "./bid-scopes";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizedMarkdown } from "./normalized-markdown";
import { extractBlocks } from "./docx-blocks";

export async function convertDocx(folder: string, id: string) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000");
    const row = db
      .prepare("SELECT generation FROM source_file WHERE id=?")
      .get(id);
    if (!row || !/^[a-f0-9-]{36}$/.test(id))
      throw new Error("源文件记录不存在");
    if (row.generation) return;
    let blocks;
    try {
      blocks = await extractBlocks(
        readFileSync(join(folder, "sources/originals", id + ".docx")),
      );
      if (!blocks.length) throw new Error("没有可读取的正文");
    } catch {
      db.prepare(
        "UPDATE source_file SET conversion_error=? WHERE id=? AND generation=0",
      ).run(
        "无法读取正文。请确认原件含文字且可用 Word 或 WPS 打开；加密文档请解密后重新导入。",
        id,
      );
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
