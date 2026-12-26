import type { DatabaseSync } from "node:sqlite";
import { formatFen, type BoqItem } from "@chengtou/contracts";
import { tenderKindFromDatabase } from "../analysis/tender-kind";
import { hasTable } from "../../infra/db/table-columns";
import {
  constructionTableRest,
  constructionTableXml,
} from "../template/construction-format-docx";

export const BOQ_CATEGORIES = [
  "分部分项",
  "措施",
  "其他",
  "规费",
  "税金",
] as const;

export type BoqCategory = (typeof BOQ_CATEGORIES)[number];

export type BoqLine = {
  category: BoqCategory;
  summary?: boolean;
  seq: string;
  code: string;
  name: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  amountFen: number;
};

const compact = (value: string) => value.replace(/\s+/gu, "");

/** “规费”本身是类名，不能像“措施项目费”一样去掉尾字。 */
function summaryCategory(name: string): BoqCategory | "合计" | undefined {
  switch (
    compact(name)
      .replace(/（[^）]*）/gu, "")
      .replace(/(工程|项目)费$/u, "$1")
  ) {
    case "分部分项工程":
      return "分部分项";
    case "措施项目":
      return "措施";
    case "其他项目":
      return "其他";
    case "规费":
      return "规费";
    case "税金":
      return "税金";
    case "合计":
    case "投标总价":
      return "合计";
  }
}

/** 各专业工程量计算规范中的措施项目章编码前四位。 */
const MEASURE_CODE = /^(0117|0215|0313|0414|0415|0504|0603|0703|0803|0902)/u;

const MEASURE_NAMES =
  /措施项目|安全文明施工|夜间施工|二次搬运|冬雨季施工|已完工程及设备保护|垂直运输|大型机械设备进出场及安拆/;

export function classifyBoqItem(
  name: string,
  spec?: string | null,
): BoqCategory {
  const text = compact(name);
  if (/税金|增值税/.test(text) && !/不含税/.test(text)) return "税金";
  if (/规费|社会保险费|住房公积金|工程排污/.test(text)) return "规费";
  if (/其他项目|暂列金额|总承包服务费|计日工/.test(text)) return "其他";
  const code = itemCode(spec);
  if (code) return MEASURE_CODE.test(code) ? "措施" : "分部分项";
  if (MEASURE_NAMES.test(text)) return "措施";
  return "分部分项";
}

function itemCode(spec: string | null | undefined) {
  const match = /^(\d{9,12})\b/u.exec((spec ?? "").trim());
  return match?.[1] ?? "";
}

function featureText(spec: string | null | undefined) {
  return (spec ?? "")
    .replace(/^\d{9,12}\s*/u, "")
    .replace(/^编码\s*/u, "")
    .trim();
}

export function confirmedConstructionItems(db: DatabaseSync): BoqItem[] {
  if (
    !hasTable(db, "pricing_summary") ||
    !db
      .prepare("SELECT 1 FROM pricing_summary WHERE confirmed_by_user=1")
      .get() ||
    tenderKindFromDatabase(db) !== "construction"
  )
    return [];
  return db
    .prepare(
      "SELECT name,spec,unit,quantity,unit_price AS unitPrice,amount_fen AS amountFen FROM pricing_item ORDER BY sort_order,id",
    )
    .all() as BoqItem[];
}

export function constructionBoqLines(items: readonly BoqItem[]): BoqLine[] {
  const counts: Record<BoqCategory, number> = {
    分部分项: 0,
    措施: 0,
    其他: 0,
    规费: 0,
    税金: 0,
  };
  const lines: BoqLine[] = [];
  const summaries = new Map<BoqCategory, BoqLine | null>();
  for (const item of items) {
    const summary = summaryCategory(item.name);
    if (summary === "合计") continue;
    if (!Number.isSafeInteger(item.amountFen) || item.amountFen === null)
      continue;
    const category = summary ?? classifyBoqItem(item.name, item.spec);
    if (!summary) counts[category] += 1;
    const name = item.name.trim();
    const feature = featureText(item.spec);
    const line = {
      category,
      ...(summary && { summary: true }),
      seq: String(counts[category]),
      code: itemCode(item.spec) || "—",
      name: feature ? `${name}（${feature.slice(0, 80)}）` : name,
      unit: item.unit?.trim() || "—",
      quantity: item.quantity?.trim() || "—",
      unitPrice: item.unitPrice?.trim() || "—",
      amount: formatFen(item.amountFen),
      amountFen: item.amountFen,
    };
    if (summary) summaries.set(category, summaries.has(category) ? null : line);
    else lines.push(line);
  }
  // 仅缺少该类明细时才取唯一汇总值，重复导入会触发总价核对。
  for (const [category, line] of summaries) {
    if (line && !counts[category]) lines.push(line);
  }
  return lines;
}

export function constructionCategoryTotals(lines: readonly BoqLine[]) {
  const totals: Record<BoqCategory, number> = {
    分部分项: 0,
    措施: 0,
    其他: 0,
    规费: 0,
    税金: 0,
  };
  for (const line of lines) totals[line.category] += line.amountFen;
  return totals;
}

export function constructionBoqBalance(
  lines: readonly BoqLine[],
  totalFen: number,
) {
  const sum = lines.reduce((n, line) => n + line.amountFen, 0);
  if (!Number.isSafeInteger(totalFen)) return;
  if (sum === totalFen) return;
  return `已标价清单分部分项、措施、其他、规费、税金合计 ${formatFen(sum)} 元，与投标总价 ${formatFen(totalFen)} 元不一致。`;
}

const FENXIANG_HEADER = [
  "序号",
  "项目编码",
  "项目名称",
  "计量单位",
  "工程量",
  "综合单价（元）",
  "合价（元）",
];
const SIMPLE_HEADER = ["序号", "项目名称", "金额（元）"];

function tableHeaderKey(xml: string) {
  const row = xml.match(/<w:tr\b[\s\S]*?<\/w:tr>/u)?.[0] ?? "";
  return [...row.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu)]
    .map((match) => compact(match[1]))
    .join("|");
}

function fenxiangRows(lines: readonly BoqLine[]) {
  return lines.map((line) => [
    line.seq,
    line.code,
    line.name,
    line.unit,
    line.quantity,
    line.unitPrice,
    line.amount,
  ]);
}

function simpleRows(lines: readonly BoqLine[]) {
  return lines.map((line) => [line.seq, line.name, line.amount]);
}

function amountOrDash(amountFen: number) {
  return amountFen ? formatFen(amountFen) : "—";
}

function levyRows(totals: Record<BoqCategory, number>) {
  const levy = totals.规费 + totals.税金;
  return [
    ["1", "规费", totals.规费 ? formatFen(totals.规费) : "—"],
    ["2", "税金", totals.税金 ? formatFen(totals.税金) : "—"],
    ["—", "合计", levy ? formatFen(levy) : "—"],
  ];
}

/**
 * 把第八章套打底稿里的占位明细表换成已标价清单行。
 * 没有明细时保留「明细见已标价工程量清单」占位，不把总价拆成假行。
 */
export function replaceConstructionBoqTables(
  xml: string,
  lines: readonly BoqLine[],
) {
  const fenxiang = lines.filter(
    (line) => !line.summary && line.category === "分部分项",
  );
  const measures = lines.filter(
    (line) => !line.summary && line.category === "措施",
  );
  const others = lines.filter(
    (line) => !line.summary && line.category === "其他",
  );
  const totals = constructionCategoryTotals(lines);
  const sumFen = lines.reduce((n, line) => n + line.amountFen, 0);
  let simpleIndex = 0;
  return xml.replace(/<w:tbl\b[\s\S]*?<\/w:tbl>/gu, (table) => {
    const header = tableHeaderKey(table);
    if (header === "序号|汇总内容|金额（元）") {
      if (!sumFen) return table;
      return constructionTableXml(
        ["序号", "汇总内容", "金额（元）"],
        [
          ["1", "分部分项工程", amountOrDash(totals.分部分项)],
          ["2", "措施项目", amountOrDash(totals.措施)],
          ["3", "其他项目", amountOrDash(totals.其他)],
          ["4", "规费", amountOrDash(totals.规费)],
          ["5", "税金", amountOrDash(totals.税金)],
          ["—", "合计", formatFen(sumFen)],
        ],
        constructionTableRest([900, 4513]),
      );
    }
    if (header.startsWith("序号|项目编码|项目名称|")) {
      if (!fenxiang.length) return table;
      return constructionTableXml(
        FENXIANG_HEADER,
        fenxiangRows(fenxiang),
        constructionTableRest([700, 1800, 2000, 800, 900, 1300]),
      );
    }
    if (header === "序号|项目名称|金额（元）") {
      if (/规费/.test(table) && /税金/.test(table)) {
        if (!totals.规费 && !totals.税金) return table;
        return constructionTableXml(
          SIMPLE_HEADER,
          levyRows(totals),
          constructionTableRest([900, 4513]),
        );
      }
      if (!/明细见/.test(table)) return table;
      const rows = simpleIndex++ === 0 ? measures : others;
      if (!rows.length) return table;
      return constructionTableXml(
        SIMPLE_HEADER,
        simpleRows(rows),
        constructionTableRest([900, 4513]),
      );
    }
    return table;
  });
}
