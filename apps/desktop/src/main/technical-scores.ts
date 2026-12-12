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
  /^(?:技术(?:部分)?评分(?:要求|标准|表|细则)|技术评审(?:标准|表)|评标办法|评分办法)$/u;

/**
 * 列名同义词。真实政府采购标书的评分表常写「评标项目 | 评标分值 | 评标方法描述」，
 * 而不是「评分项 | 分值 | 评分标准」；同一份文件里还可能拆成技术、商务多张表。
 */
const nameColumns = [
  "技术评分项",
  "评分项",
  "评分因素",
  "评分项目",
  "评标项目",
  "评审项目",
  "评标因素",
  "评审因素",
  "评分内容",
  "评审内容",
];
const pointsColumns = [
  "分值",
  "满分",
  "最高分",
  "分值（分）",
  "标准分值",
  "评标分值",
  "评审分值",
  "权重分值",
];
const criterionColumns = [
  "评分标准",
  "评分细则",
  "评审标准",
  "评标方法描述",
  "评审方法描述",
  "评分方法",
  "评标方法",
  "评分说明",
  "评审说明",
];
/** 价格分不属于技术评分，宽松兜底时按名称排掉。 */
const priceItem = /(价格|报价|投标报价|磋商报价)/u;
/** 商务、资格、符合性这类表即使有「评分项/分值/标准」三列也不进技术评分。 */
const nonTechnicalHeading = /(商务|资格|符合性|报价|价格)/u;

interface TableColumns {
  nameCol: number;
  pointsCol: number;
  criterionCol: number;
  category: number;
  explicit: boolean;
}

function tableColumns(header: string[]): TableColumns {
  const find = (candidates: string[]) =>
    header.findIndex((cell) => candidates.includes(cell));
  const nameCol = find(nameColumns);
  return {
    nameCol,
    pointsCol: find(pointsColumns),
    criterionCol: find(criterionColumns),
    category: find(["评分类别", "评审类别", "评分类型", "类别"]),
    explicit: header.includes("技术评分项"),
  };
}

/** 合并的表名和空行可出现在列名之前，行号仍按原表计算。 */
function scoreHeader(rows: string[][]) {
  for (const [index, row] of rows.entries()) {
    const cells = row.map((cell) => cell.trim());
    const columns = tableColumns(cells);
    if (columns.nameCol >= 0) return { ...columns, index };
    if (cells.filter(Boolean).length > 1) break;
  }
  return null;
}

export function extractTechnicalScores(copy: WorkingCopy): TechnicalScores {
  const result = emptyScores();
  // 先按严格口径找「技术评分」表；一个都没有时退回宽松口径（评标项目表）。
  const lenient = !hasTechnicalTable(copy);
  for (const file of copy.files) {
    let underTechnicalHeading = false;
    let nonTechnicalHeading: string | undefined;
    let previousOrdinal = -1;
    for (const block of file.blocks) {
      // 工作副本可能跳过其他标段，跳过的标题不能为后续表格提供上下文。
      if (block.ordinal !== previousOrdinal + 1) {
        underTechnicalHeading = false;
        nonTechnicalHeading = undefined;
      }
      previousOrdinal = block.ordinal;
      if (block.kind === "heading") {
        const text = block.text.trim();
        underTechnicalHeading = technicalHeading.test(text);
        nonTechnicalHeading =
          !underTechnicalHeading && nonTechnicalHeadingOf(text)
            ? text
            : undefined;
      }
      if (block.kind !== "table" || !block.rows?.length) continue;
      const header = scoreHeader(block.rows);
      if (!header) continue;
      const { nameCol, pointsCol, criterionCol, category, explicit } = header;
      const strictAccepted = explicit || category >= 0 || underTechnicalHeading;
      if (!strictAccepted && !lenient) continue;
      // 宽松口径仍要避开商务、资格、符合性这类明显不属于技术评分的表。
      if (!strictAccepted && nonTechnicalHeading) continue;
      if (pointsCol < 0 || criterionCol < 0) {
        if (strictAccepted && !lenient)
          throw new Error(
            `${file.name} 块 ${block.ordinal} 缺少分值或评分标准列，请核对原表。`,
          );
        continue;
      }
      const sourceKey = `${file.id}:${file.generation}:${block.ordinal}`;
      for (let index = header.index + 1; index < block.rows.length; index++) {
        const row = block.rows[index];
        const name = row[nameCol]?.trim(),
          criterion = row[criterionCol]?.trim();
        const categoryValue = category >= 0 ? row[category]?.trim() : "";
        if (!strictAccepted) {
          // 宽松口径：只要名称像价格/报价就跳过，其余当作技术评分候选。
          if (!name || priceItem.test(name)) continue;
        } else if (
          category >= 0 &&
          !["技术", "技术部分", "技术评分"].includes(categoryValue ?? "")
        )
          continue;
        const rowNumber = index + 1;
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
          if (!Number.isFinite(points) || points < 0 || !criterion) {
            // 宽松口径下分值写「详见…」之类的行跳过，不因此整表失败。
            if (!strictAccepted) continue;
            throw new Error(
              `${file.name} 块 ${block.ordinal} 第 ${rowNumber} 行缺少明确的正数分值或评分标准，请核对原文。`,
            );
          }
          if (points === 0) continue;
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

/**
 * 只在标题确实是「商务/资格/符合性/报价」类的评分表时才排除；
 * 「第四章 资格审查与评标」这种既有资格又有评标的章不能整体排除。
 */
function nonTechnicalHeadingOf(text: string): boolean {
  if (/技术/u.test(text)) return false;
  if (!nonTechnicalHeading.test(text)) return false;
  return /(表|办法|标准|细则)$/u.test(text);
}

/** 严格口径：表头出现「技术评分项」，或表头有类别列 / 处于技术评分标题下。 */
function hasTechnicalTable(copy: WorkingCopy): boolean {
  for (const file of copy.files) {
    let underTechnicalHeading = false;
    let previousOrdinal = -1;
    for (const block of file.blocks) {
      if (block.ordinal !== previousOrdinal + 1) underTechnicalHeading = false;
      previousOrdinal = block.ordinal;
      if (block.kind === "heading") {
        underTechnicalHeading = technicalHeading.test(block.text.trim());
      }
      if (block.kind !== "table" || !block.rows?.length) continue;
      const columns = scoreHeader(block.rows);
      if (
        columns &&
        (columns.explicit || columns.category >= 0 || underTechnicalHeading)
      )
        return true;
    }
  }
  return false;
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
