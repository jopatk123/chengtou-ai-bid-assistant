import type { DatabaseSync } from "node:sqlite";
import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";
import { lockedVersion } from "../analysis/analysis-results";
import { readQuotableFacts } from "../facts/quotable-facts";

export function tenderBlocks(
  db: DatabaseSync,
  templateId?: string,
): SourceBlock[] {
  const scope = lockedVersion(db);
  if (!scope) return [];
  const raw = db
    .prepare("SELECT payload_json FROM scope_version WHERE version=?")
    .get(scope)?.payload_json;
  if (typeof raw !== "string") return [];
  const copy = JSON.parse(raw) as WorkingCopy;
  if (copy.files?.length !== 1) return [];
  if (
    templateId &&
    !db
      .prepare(
        "SELECT 1 FROM template WHERE id=? AND source_kind='tender' AND source_file_id=?",
      )
      .get(templateId, copy.files[0].id)
  )
    return [];
  return copy.files[0].blocks;
}

export function singleLot(blocks: SourceBlock[]) {
  const lots = new Set(
    blocks.flatMap((b) =>
      [...b.text.matchAll(/采购包\s*(\d+)\s*[:：]/gu)].map((m) => m[1]),
    ),
  );
  if (lots.size !== 1) return;
  const [lot] = lots;
  const tables = blocks.filter(
    (b, i) =>
      b.rows?.[0]?.includes("标的名称") &&
      blocks[i - 1]?.text.replace(/\s/g, "") === "采购包" + lot + "：",
  );
  if (tables.length !== 1 || tables[0].rows?.length !== 2) return;
  const [header, row] = tables[0].rows;
  const get = (key: string) => row[header.indexOf(key)]?.trim();
  const serial = get("序号");
  const item =
    get("品目号") ||
    (serial === "1" &&
    blocks.some(
      (b) => b.rows?.[0]?.[1] === "品目号" && b.rows[1]?.[1] === "*-1",
    )
      ? lot + "-1【待复核】"
      : "");
  return {
    lot,
    item,
    name: get("标的名称"),
    industry: get("所属行业"),
    quantity: [get("数量"), get("计量单位")].join(""),
    deposit: get("投标保证金（元）"),
  };
}

export function formIdentifiers(db: DatabaseSync, blocks: SourceBlock[]) {
  const form = singleLot(blocks);
  if (!form) return;
  const facts = readQuotableFacts(db, true);
  const values = (label: string) => facts.filter((f) => f.label === label);
  const lots = values("采购包"),
    items = values("品目号");
  if (lots.length && (lots.length !== 1 || lots[0].value !== form.lot)) return;
  return {
    ...form,
    item: items.length === 1 ? items[0].value : items.length ? "" : form.item,
  };
}

export function formValue(
  form: ReturnType<typeof formIdentifiers>,
  context: string,
) {
  if (!form) return;
  if (/^（所投采购包：（由投标人填写）$/u.test(context.replace(/\s/g, "")))
    return form.lot;
  if (
    context.startsWith(
      "序号 | 标的名称 | 投标总价 | 数量 | 投标保证金 | 备注 · 投标保证金（第 1 行）",
    ) &&
    /^\d+(?:\.\d{1,2})?$/u.test(form.deposit ?? "")
  )
    return Number(form.deposit).toFixed(2);
  if (
    context.startsWith(
      "采购包 | 品目号 | 投标标的 | 数量 | 规格 | 来源地 | 备注 · ",
    )
  ) {
    if (context.endsWith(" · 投标标的（第 1 行）")) return form.name;
    if (context.endsWith(" · 数量（第 1 行）")) return form.quantity;
  }
}
