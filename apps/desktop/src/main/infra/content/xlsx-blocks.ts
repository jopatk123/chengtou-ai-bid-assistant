import ExcelJS from "exceljs";
import type { SourceBlock } from "@chengtou/contracts";
import { SourceReadError } from "../../modules/ingest/source-format";

/**
 * XLSX → 块。每个工作表先出一个标题块（工作表名），再出一张表格块。
 *
 * 读的是显示值：日期按年月日、公式取缓存结果、富文本拼成纯文本、错误值保留错误码。
 * 合并单元格只在左上角保留文字，其余留空——恢复成视觉上的重复会破坏按行取值的
 * 解析（例如评分表里「分值」列一格里一行数字），也会让原文核对时找不到对应格。
 */

/** 单个工作表的规模上限；超过时整份拒绝，避免截断后丢内容还不报错。 */
const MAX_ROWS = 5000;
const MAX_COLUMNS = 100;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

// ExcelJS 用 UTC 存储无时区的表格时间，按本地时区读取会把截止时间推迟八小时。
function dateText(value: Date): string {
  const time = `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}`;
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}${
    time === "00:00" ? "" : " " + time
  }`;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "是" : "否";
  if (value instanceof Date) return dateText(value);
  if (typeof value === "object") {
    if ("richText" in value)
      return value.richText
        .map((part) => part.text)
        .join("")
        .trim();
    if ("text" in value) return String(value.text).trim();
    if ("formula" in value || "sharedFormula" in value)
      return value.result == null ? "【公式无缓存值】" : cellText(value.result);
    if ("error" in value) return String(value.error);
  }
  return String(value).trim();
}

/**
 * 合并单元格只在左上角保留文字。
 *
 * exceljs 会把合并区域的每个格子都返回同一个值，直接取会把标题重复成整行，
 * 也让「按行取值」的解析取到重复内容。判据是格子的地址是否等于合并区域的主格。
 */
function mergedAway(cell: ExcelJS.Cell): boolean {
  return cell.isMerged && cell.master?.address !== cell.address;
}

function sheetRows(worksheet: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  const rowCount = worksheet.rowCount;
  const columnCount = worksheet.columnCount;
  if (rowCount > MAX_ROWS || columnCount > MAX_COLUMNS)
    throw new SourceReadError("XlsxTooLargeError");
  for (let index = 1; index <= rowCount; index += 1) {
    const row = worksheet.getRow(index);
    const cells: string[] = [];
    for (let column = 1; column <= columnCount; column += 1) {
      const cell = row.getCell(column);
      cells.push(mergedAway(cell) ? "" : cellText(cell.value));
    }
    while (cells.length && !cells.at(-1)) cells.pop();
    rows.push(cells);
  }
  // 保留表内空行，出处行号与原工作表对齐。
  while (rows.length && !rows.at(-1)?.length) rows.pop();
  return rows;
}

/** exceljs 自带一套 Buffer 类型声明，与当前 @types/node 的泛型 Buffer 不兼容。 */
type XlsxInput = Parameters<ExcelJS.Xlsx["load"]>[0];

export async function extractXlsxBlocks(
  buffer: Buffer,
): Promise<SourceBlock[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as XlsxInput);
  } catch {
    throw new SourceReadError("XlsxUnreadableError");
  }
  const blocks: SourceBlock[] = [];
  for (const worksheet of workbook.worksheets) {
    const rows = sheetRows(worksheet);
    if (!rows.length) continue;
    const name = worksheet.name.trim();
    if (name)
      blocks.push({
        ordinal: blocks.length,
        kind: "heading",
        level: 2,
        text: name,
      });
    blocks.push({
      ordinal: blocks.length,
      kind: "table",
      rows,
      text: rows.map((row) => row.join(" | ")).join("\n"),
    });
  }
  if (!blocks.length) throw new SourceReadError("EmptyWorkbookError");
  return blocks;
}
