import type { AnalysisRunVersion } from "@chengtou/contracts";
import type {
  TechnicalScores,
  TechnicalScoreState,
  WorkingCopy,
} from "@chengtou/contracts";
import { readAnalysis, runAnalysis } from "./analysis-results";

function emptyScores(): TechnicalScores {
  return { items: [], rules: [], sources: {} };
}
const notes = /^(?:通用)?评分(?:说明|规则|要求)$|^说明$|^备注$/u;
const technicalHeading =
  /^(?:技术(?:部分)?评分(?:要求|标准|表|细则)|技术评审(?:标准|表))$/u;

export function extractTechnicalScores(copy: WorkingCopy): TechnicalScores {
  const result = emptyScores();
  for (const file of copy.files) {
    let underTechnicalHeading = false;
    let previousOrdinal = -1;
    for (const block of file.blocks) {
      // 工作副本可能跳过其他标段，跳过的标题不能为后续表格提供上下文。
      if (block.ordinal !== previousOrdinal + 1) underTechnicalHeading = false;
      previousOrdinal = block.ordinal;
      if (block.kind === "heading") {
        underTechnicalHeading = technicalHeading.test(block.text.trim());
      }
      if (block.kind !== "table" || !block.rows?.length) continue;
      const [rawHeader, ...rows] = block.rows,
        header = rawHeader.map((cell) => cell.trim());
      const explicit = header.indexOf("技术评分项");
      const nameCol =
        explicit >= 0
          ? explicit
          : header.findIndex((cell) =>
              ["评分项", "评分因素", "评分项目"].includes(cell),
            );
      const category = header.findIndex((cell) =>
        ["评分类别", "评审类别", "评分类型", "类别"].includes(cell),
      );
      if (
        nameCol < 0 ||
        (explicit < 0 && category < 0 && !underTechnicalHeading)
      )
        continue;
      const pointsCol = header.findIndex((cell) =>
        ["分值", "满分", "最高分", "分值（分）"].includes(cell),
      );
      const criterionCol = header.findIndex((cell) =>
        ["评分标准", "评分细则", "评审标准"].includes(cell),
      );
      if (pointsCol < 0 || criterionCol < 0) {
        if (explicit >= 0 || underTechnicalHeading)
          throw new Error(
            `${file.name} 块 ${block.ordinal} 缺少分值或评分标准列，请核对原表。`,
          );
        continue;
      }
      const sourceKey = `${file.id}:${file.generation}:${block.ordinal}`;
      for (const [index, row] of rows.entries()) {
        if (
          category >= 0 &&
          !["技术", "技术部分", "技术评分"].includes(row[category]?.trim())
        )
          continue;
        const name = row[nameCol]?.trim(),
          criterion = row[criterionCol]?.trim();
        const rowNumber = index + 2;
        if (!name) {
          if (criterion || row[pointsCol]?.trim())
            throw new Error(
              `${file.name} 块 ${block.ordinal} 第 ${rowNumber} 行缺少评分项名称，请核对原文。`,
            );
          continue;
        }
        if (/^(总计|合计|小计|总分)$/u.test(name)) continue;
        if (notes.test(name)) {
          if (!criterion) continue;
          result.rules.push({ text: criterion, sourceKey, row: rowNumber });
        } else {
          const score = /^(\d+(?:\.\d+)?)\s*分?$/u.exec(
            row[pointsCol]?.trim() ?? "",
          );
          const points = score ? Number(score[1]) : NaN;
          if (!Number.isFinite(points) || points <= 0 || !criterion)
            throw new Error(
              `${file.name} 块 ${block.ordinal} 第 ${rowNumber} 行缺少明确的正数分值或评分标准，请核对原文。`,
            );
          result.items.push({
            id: `${sourceKey}:${rowNumber}`,
            name,
            points,
            criterion,
            sourceKey,
            row: rowNumber,
          });
        }
        result.sources[sourceKey] ??= {
          fileId: file.id,
          generation: file.generation,
          ordinal: block.ordinal,
          label: `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}`,
          block,
        };
      }
    }
  }
  if (!result.items.length && !result.rules.length)
    throw new Error(
      "未找到明确标注的技术评分表，请核对技术评分项、分值和评分标准三列。",
    );
  return result;
}
export function technicalScores(folder: string): TechnicalScoreState {
  const { lockedVersion, result, confirmedAt, analysisRevision } =
    readAnalysis<TechnicalScores>(folder, "techRequirements");
  return {
    lockedVersion,
    confirmedAt,
    analysisRevision,
    result: result && {
      ...(result.payload ?? emptyScores()),
      version: result.version,
      scopeVersion: result.scopeVersion,
      userEdited: result.userEdited,
      manual: result.manual,
      error: result.error,
    },
  };
}
export function runTechnicalScores(
  folder: string,
  expectedVersion: AnalysisRunVersion,
) {
  runAnalysis(
    folder,
    "techRequirements",
    expectedVersion,
    extractTechnicalScores,
  );
}
