import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { OutlineCandidate, WorkingCopy } from "@chengtou/contracts";
import { confirmedAnalysis, lockedVersion } from "../analysis/analysis-results";

const formatHeading =
  /^(?:第[零〇一二三四五六七八九十百\d]+[章节]\s*[、：:.．]?\s*)?(?:投标|响应)文件格式$/u;
const chapterLine = /^第[零〇一二三四五六七八九十百\d]+章[\s、：:．.]+\S/u;
/** 「索引」后面的一级条目，如「一、投标函」；真实标书的格式章多用这种写法。 */
const indexItem = /^[一二三四五六七八九十]+、\S{1,40}$/u;

export function extractOutlineCandidates(
  copy: WorkingCopy,
): OutlineCandidate[] {
  const candidates: OutlineCandidate[] = [];
  for (const file of copy.files) {
    let directory = false;
    let section: number | undefined;
    let inChild = false;
    let inIndex = false;
    let hasIndexItem = false;
    let previous = -1;
    for (const block of file.blocks) {
      if (block.ordinal !== previous + 1) {
        section = undefined;
        directory = false;
        inIndex = false;
      }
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
      if (/^(?:响应|投标)文件主要目录$/u.test(block.text.trim())) {
        directory = true;
        continue;
      }
      if (directory) {
        const text = block.text.trim();
        if (indexItem.test(text)) {
          add(text, "index");
          continue;
        }
        if (/^\d+\.\d+/u.test(text)) continue;
        directory = false;
      }
      if (block.kind === "heading") {
        const level = block.level ?? 1;
        if (formatHeading.test(block.text.trim())) {
          section = level;
          inIndex = false;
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
      const text = block.text.trim();
      // 「索引」是一级章节清单：资格及资信、报价、技术商务三部分各有一份。
      if (text === "索引") {
        inIndex = true;
        hasIndexItem = false;
        continue;
      }
      if (inIndex) {
        // 清单后紧接正文「一、…」时，编号重新开始就是索引边界。
        if (
          indexItem.test(text) &&
          !(hasIndexItem && text.startsWith("一、"))
        ) {
          hasIndexItem = true;
          add(text, "index");
          continue;
        }
        inIndex = false;
      }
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
  // 同名章节保留独立出处：真实标书里「技术部分」可能在不同分册里各出现一次。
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
