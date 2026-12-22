import type { AnalysisRunVersion } from "@chengtou/contracts";
import type {
  PurchaserField,
  PurchaserState,
  WorkingCopy,
} from "@chengtou/contracts";
import { readAnalysis, runAnalysis } from "./analysis-results";

const buyer = /^(采购人|招标人|甲方)(.*)$/u;
const other =
  /^(采购代理|招标代理|代理机构|代理人|项目联系人|乙方|供应商|投标人|监督|质疑|投诉)/u;
const roles = new Set(["角色", "主体", "单位类型", "身份"]);
type Label = PurchaserField["label"];
const fields = new Map<string, Label>([
  ["名称", "采购人"],
  ["单位名称", "采购人"],
  ["联系人", "联系人"],
  ["项目联系人", "联系人"],
  ["电话", "联系电话"],
  ["联系电话", "联系电话"],
  ["联系方式", "联系方式"],
  ["联系号码", "联系电话"],
]);
const inlineFieldBoundary =
  /[，, \t]+(?=(?:(?:采购代理机构|招标代理机构|代理机构|采购人|招标人|甲方|乙方|供应商|投标人)(?:单位名称|名称|信息|联系人|联系电话|联系方式|地址)?|项目联系人|联系人|联系电话|联系方式|电话|地址)\s*[:：])/gu;
function key(text: string) {
  return text
    .trim()
    .replace(/^(?:[（(]?[一二三四五六七八九十\d]+[)）.、．])\s*/u, "")
    .replace(/[:：]$/u, "")
    .trim();
}
function buyerSection(text: string) {
  return /^(?:采购人|招标人|甲方)(?:信息|联系方式)?$/u.test(key(text));
}

type Found = { label: Label; value: string; row?: number };
function capture(
  label: string,
  value: string,
  context: boolean,
  found: Found[],
  row?: number,
): boolean {
  const name = key(label).replace(/\s+/gu, "");
  if (!value.trim() && buyerSection(name)) return true;
  const explicit = buyer.exec(name);
  if (!explicit && other.test(name)) return false;
  const suffix = explicit ? explicit[2] || "名称" : name;
  const field = fields.get(suffix);
  if (!field)
    return (
      ["地址", "联系地址", "邮编", "邮箱"].includes(suffix) &&
      (Boolean(explicit) || context)
    );
  const active = Boolean(explicit) || context;
  if (active && value.trim())
    found.push({ label: field, value: value.trim(), row });
  return active;
}

function tableFields(rows: string[][], inSection: boolean): Found[] {
  const found: Found[] = [];
  const header = (rows[0] ?? []).map(key);
  const role = header.findIndex((cell) => roles.has(cell));
  const known = (cell: string) => {
    const suffix = buyer.exec(cell)?.[2];
    return (
      roles.has(cell) ||
      fields.has(cell) ||
      buyerSection(cell) ||
      (suffix !== undefined && fields.has(suffix)) ||
      other.test(cell) ||
      cell === "备注" ||
      cell === "序号"
    );
  };
  if (header.length && header.every(known)) {
    const buyerHeader = header.some((cell) => buyer.test(cell));
    const otherHeader = header.some((cell) => other.test(cell));
    rows.slice(1).forEach((row, index) => {
      const context =
        role >= 0
          ? buyerSection(row[role] ?? "")
          : (inSection || buyerHeader) && !otherHeader;
      if (role >= 0 && !context) return;
      header.forEach((label, column) => {
        const value = row[column] ?? "";
        // 合同签署栏的「甲方：| 乙方：」下常是住所、账号等表单项。
        if (buyerSection(label) && /^\s*[^：:\n]{1,24}\s*[:：]/u.test(value))
          return;
        capture(label, value, context, found, index + 2);
      });
    });
  } else {
    let active = inSection;
    rows.forEach((row, index) => {
      for (let i = 0; i + 1 < row.length; i += 2)
        active = capture(row[i], row[i + 1], active, found, index + 1);
      if (row.length === 1) active = buyerSection(row[0]);
    });
  }
  return found;
}

export function extractPurchaser(copy: WorkingCopy): PurchaserField[] {
  const result: PurchaserField[] = [];
  for (const file of copy.files) {
    let active = false,
      previous = -1;
    for (const block of file.blocks) {
      if (block.ordinal !== previous + 1) active = false;
      previous = block.ordinal;
      let found: Found[] = [];
      if (block.kind === "table") {
        found = tableFields(block.rows ?? [], active);
        active = false;
      } else {
        if (block.kind === "heading") active = false;
        for (const line of block.text
          .replace(inlineFieldBoundary, "\n")
          .split(/[\r\n]+|[；;]\s*(?=[^；;：:]{1,16}[:：])/u)) {
          const match = /^\s*([^:：]+?)\s*[:：]\s*(.*)$/u.exec(line);
          if (!match || !match[2].trim()) active = buyerSection(line);
          else active = capture(match[1], match[2], active, found);
        }
      }
      for (const { label, value, row } of found) {
        result.push({
          label,
          value,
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
      }
    }
  }
  if (!result.length)
    throw new Error(
      "未找到能明确归属采购人、招标人或甲方的名称或联系方式，请核对原文角色标注。",
    );
  return result;
}
export function purchaser(folder: string): PurchaserState {
  const { lockedVersion, result } = readAnalysis<PurchaserField[]>(
    folder,
    "partAInfo",
  );
  return {
    lockedVersion,
    result: result && {
      version: result.version,
      scopeVersion: result.scopeVersion,
      userEdited: result.userEdited,
      manual: result.manual,
      error: result.error,
      fields: result.payload ?? [],
    },
  };
}
export function runPurchaser(folder: string, version: AnalysisRunVersion) {
  runAnalysis(folder, "partAInfo", version, extractPurchaser);
}
