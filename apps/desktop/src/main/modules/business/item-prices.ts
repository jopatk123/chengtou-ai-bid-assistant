import type { DatabaseSync } from "node:sqlite";
import { formatFen } from "@chengtou/contracts";
import { tableCellContext } from "../template/template-scan";
import {
  constructionBoqLines,
  constructionCategoryTotals,
  isConstructionSummaryName,
  type BoqCategory,
} from "./construction-boq";
import { tenderBlocks } from "./tender-forms";

const header = [
  "序号",
  "技术服务项目",
  "技术服务内容及技术要求概况",
  "单价（元）",
];
const compact = (s: string) => s.replace(/\s+/gu, "");
function category(name: string) {
  const text = compact(name).replace(/（[^）]*）/gu, "");
  const keys = [
    /^(?:新增)?(?:近海)?雷达(?:监测站)?数据服务$/u,
    /^高点视频监控数据服务$/u,
    /^(?:海水上新型洞察)?感知(?:数据综合平台|应用模块)搭建(?:技术服务|与\d+年运维)?$/u,
  ];
  const hits = keys.flatMap((re, i) => (re.test(text) ? [i] : []));
  return hits.length === 1 ? hits[0] : undefined;
}

export function matchItemPrices(
  names: string[],
  items: { name: string; quantity: string; amount: number }[],
  total: number,
) {
  if (
    !names.length ||
    names.length !== items.length ||
    items.some(
      (i) =>
        !/^1(?:\.0+)?$/u.test(i.quantity) || !Number.isSafeInteger(i.amount),
    ) ||
    items.reduce((n, i) => n + i.amount, 0) !== total
  )
    return;
  const matches = names.map((name) => {
    const exact = items.filter((i) => compact(i.name) === compact(name));
    const key = category(name);
    const hits =
      exact.length || key === undefined
        ? exact
        : items.filter((i) => category(i.name) === key);
    return hits.length === 1 ? hits[0] : undefined;
  });
  if (matches.includes(undefined) || new Set(matches).size !== names.length)
    return;
  return [...matches.map((i) => formatFen(i!.amount)), formatFen(total)];
}

export function priceCells(
  db: DatabaseSync,
  templateId: string,
  total: number,
) {
  const candidates = new Set<string>();
  for (const { rows } of tenderBlocks(db, templateId)) {
    if (
      rows?.[0]?.join("|") !== header.join("|") ||
      rows.at(-1)?.[0] !== "合计"
    )
      continue;
    const body = rows.slice(1, -1);
    if (
      body.some(
        (r, i) => r[0] !== String(i + 1) || !r[1]?.trim() || r[3]?.trim(),
      )
    )
      continue;
    candidates.add(JSON.stringify(body.map((r) => r[1])));
  }
  if (candidates.size !== 1) return;
  const names: string[] = JSON.parse([...candidates][0]);
  const items = db
    .prepare("SELECT name,quantity,amount_fen AS amount FROM pricing_item")
    .all() as { name: string; quantity: string; amount: number }[];
  const amounts = matchItemPrices(names, items, total);
  return names.concat("合计").map((name, i) => ({
    name,
    context: tableCellContext(header, header[3], i + 1),
    value: amounts?.[i],
  }));
}

const constructionSummaryHeader = ["序号", "汇总内容", "金额（元）"];
const constructionSummaryRows = [
  "分部分项工程",
  "措施项目",
  "其他项目",
  "规费",
  "税金",
  "合计",
];

function summaryKey(name: string) {
  return compact(name)
    .replace(/（[^）]*）/gu, "")
    .replace(/费$/u, "");
}

const summaryCategory: Record<string, BoqCategory> = {
  分部分项工程: "分部分项",
  措施项目: "措施",
  其他项目: "其他",
  规费: "规费",
  税金: "税金",
};

/** 施工第八章汇总表：先对同名汇总行，否则按已标价清单分类合计。 */
export function constructionSummaryCells(db: DatabaseSync, total: number) {
  const items = db
    .prepare("SELECT name,amount_fen AS amountFen FROM pricing_item")
    .all() as {
    name: string;
    amountFen: number | null;
  }[];
  const named = new Map<string, number>();
  const conflict = new Set<string>();
  for (const item of items) {
    if (!isConstructionSummaryName(item.name)) continue;
    const key = summaryKey(item.name);
    if (!Number.isSafeInteger(item.amountFen) || item.amountFen === null) {
      conflict.add(key);
      continue;
    }
    if (named.has(key) && named.get(key) !== item.amountFen) conflict.add(key);
    else named.set(key, item.amountFen);
  }
  for (const key of conflict) named.delete(key);
  const totals = constructionCategoryTotals(constructionBoqLines(items));
  const body = constructionSummaryRows.slice(0, -1).map((label) => {
    const key = summaryKey(label);
    if (named.has(key)) return named.get(key);
    const category = summaryCategory[label];
    const amount = category ? totals[category] : 0;
    return amount > 0 ? amount : undefined;
  });
  return constructionSummaryRows.map((name, index) => ({
    name,
    context: tableCellContext(
      constructionSummaryHeader,
      "金额（元）",
      index + 1,
    ),
    value:
      name === "合计"
        ? Number.isSafeInteger(total)
          ? formatFen(total)
          : undefined
        : body[index] !== undefined
          ? formatFen(body[index]!)
          : undefined,
  }));
}
