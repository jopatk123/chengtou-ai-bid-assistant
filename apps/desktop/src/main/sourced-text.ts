import type {
  SourcedPassage,
  SourcedTextState,
  WorkingCopy,
} from "@chengtou/contracts";
import { readAnalysis } from "./analysis-results";
import { labeledFields } from "./labeled-fields";

export function extractSourcedText(
  copy: WorkingCopy,
  labels: readonly string[],
  title: string,
): SourcedPassage[] {
  const clauses: SourcedPassage[] = [];
  for (const file of copy.files) {
    let section = false;
    let previous = -1;
    for (const block of file.blocks) {
      if (previous + 1 !== block.ordinal) section = false;
      previous = block.ordinal;
      if (block.kind === "heading") {
        const title = block.text
          .trim()
          .replace(
            /^(?:第[一二三四五六七八九十百\d]+[章节]|[一二三四五六七八九十\d]+[、．.])\s*/u,
            "",
          );
        section = labels.some((label) => title === label);
        continue;
      }
      const add = (text: string, row?: number) => {
        clauses.push({
          text,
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
      if (section && block.kind === "paragraph") {
        for (const line of block.text.split(/\r?\n/u))
          if (line.trim()) add(line.trim());
      } else {
        for (const { value, row } of labeledFields(block, labels))
          add(value, row);
      }
    }
  }
  if (!clauses.length)
    throw new Error(`未提取到明确标注的${title}，请核对原文。`);
  return clauses;
}

export function readSourcedText(
  folder: string,
  itemKey: "projectOverview" | "responseFileRequirements",
): SourcedTextState {
  const { lockedVersion, result } = readAnalysis<SourcedPassage[]>(
    folder,
    itemKey,
  );
  return {
    lockedVersion,
    result: result && {
      version: result.version,
      scopeVersion: result.scopeVersion,
      manual: result.manual,
      userEdited: result.userEdited,
      clauses: result.payload ?? [],
      error: result.error,
    },
  };
}
