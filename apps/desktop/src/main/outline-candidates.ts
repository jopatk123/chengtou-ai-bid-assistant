import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { OutlineCandidate, WorkingCopy } from "@chengtou/contracts";
import { confirmedAnalysis, lockedVersion } from "./analysis-results";

const formatHeading =
  /^(?:第[零〇一二三四五六七八九十百\d]+[章节]\s*[、：:.．]?\s*)?(?:投标|响应)文件格式$/u;
const chapterLine = /^第[零〇一二三四五六七八九十百\d]+章[\s、：:．.]+\S/u;

export function extractOutlineCandidates(
  copy: WorkingCopy,
): OutlineCandidate[] {
  const candidates: OutlineCandidate[] = [];
  for (const file of copy.files) {
    let section: number | undefined;
    let inChild = false;
    let previous = -1;
    for (const block of file.blocks) {
      if (block.ordinal !== previous + 1) section = undefined;
      previous = block.ordinal;
      const add = (title: string, position: string, row?: number) => {
        if (!title.trim()) return;
        candidates.push({
          id: JSON.stringify([
            file.id,
            file.generation,
            block.ordinal,
            position,
          ]),
          title: title.trim(),
          source: {
            fileId: file.id,
            generation: file.generation,
            ordinal: block.ordinal,
            block,
            row,
            label:
              `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}` +
              (row ? ` · 行 ${row}` : ""),
          },
        });
      };
      if (block.kind === "heading") {
        const level = block.level ?? 1;
        if (formatHeading.test(block.text.trim())) {
          section = level;
          inChild = false;
        } else if (section !== undefined) {
          if (level <= section) section = undefined;
          else {
            inChild = true;
            if (level === section + 1) add(block.text, "heading");
          }
        }
        continue;
      }
      if (section === undefined || inChild) continue;
      if (block.kind === "table") {
        const rows = block.rows ?? [];
        const column =
          rows[0]?.findIndex((cell) =>
            ["一级章节", "一级章节名称", "一级目录"].includes(cell.trim()),
          ) ?? -1;
        if (column >= 0)
          rows
            .slice(1)
            .forEach((row, i) => add(row[column] ?? "", `row-${i + 2}`, i + 2));
      } else {
        block.text.split(/\r?\n/u).forEach((line, i) => {
          if (chapterLine.test(line.trim())) add(line, `line-${i + 1}`);
        });
      }
    }
  }
  return candidates;
}

export function readCurrentCandidates(
  db: DatabaseSync,
  scopeVersion: number,
  confirmedAt: string,
  analysisRevision?: string,
) {
  const current =
    Number.isSafeInteger(scopeVersion) && lockedVersion(db) === scopeVersion
      ? confirmedAnalysis(db, scopeVersion)
      : undefined;
  if (
    !confirmedAt ||
    current?.confirmedAt !== confirmedAt ||
    (analysisRevision !== undefined && current.revision !== analysisRevision)
  )
    throw new Error("请先核对并确认当前范围的解析结果。");
  const row = db
    .prepare("SELECT payload_json FROM scope_version WHERE version=?")
    .get(scopeVersion)!;
  return extractOutlineCandidates(
    JSON.parse(String(row.payload_json)) as WorkingCopy,
  );
}

export function outlineCandidates(
  folder: string,
  scopeVersion: number,
  confirmedAt: string,
) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readCurrentCandidates(db, scopeVersion, confirmedAt);
  } finally {
    db.close();
  }
}
