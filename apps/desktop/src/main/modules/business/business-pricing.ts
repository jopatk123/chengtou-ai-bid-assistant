import { tenderKindFromDatabase } from "../analysis/tender-kind";
import {
  constructionBoqBalance,
  constructionBoqLines,
} from "./construction-boq";
import { syncPricingFields } from "./pricing-fields";
import type {
  PricingDeclaredInput,
  PricingIssue,
  PricingItem,
  PricingItemInput,
  PricingState,
  PricingSummary,
} from "@chengtou/contracts";
import {
  chineseAmountMatchesFen,
  decimalToFen,
  formatFen,
  multiplyToFen,
  parseDecimalString,
  toChineseAmount,
} from "@chengtou/contracts";
import { randomUUID } from "node:crypto";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { withProject } from "../../infra/db/project-transaction";
import { hasTable } from "../../infra/db/table-columns";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

const ITEM_COLUMNS =
  "id, project_id, name, spec, unit, quantity, unit_price, amount_fen, sort_order, source";

function projectId(db: DatabaseSync): string {
  const row = db.prepare("SELECT id FROM project LIMIT 1").get() as
    { id: string } | undefined;
  if (!row) throw new Error("项目库缺少项目记录");
  return row.id;
}

function touchProject(db: DatabaseSync, stamp: string) {
  db.prepare("UPDATE project SET updated_at=?").run(stamp);
}

function itemOf(row: Row): PricingItem {
  return {
    id: String(row.id),
    name: String(row.name),
    spec: text(row.spec),
    unit: text(row.unit),
    quantity: text(row.quantity),
    unitPrice: text(row.unit_price),
    amountFen:
      row.amount_fen === null || row.amount_fen === undefined
        ? null
        : Number(row.amount_fen),
    sortOrder: Number(row.sort_order),
    source: String(row.source) as PricingItem["source"],
  };
}

function readItems(db: DatabaseSync): PricingItem[] {
  if (!hasTable(db, "pricing_item")) return [];
  return (
    db
      .prepare(
        `SELECT ${ITEM_COLUMNS} FROM pricing_item ORDER BY sort_order ASC, rowid ASC`,
      )
      .all() as Row[]
  ).map(itemOf);
}

function defaultSummary(): PricingSummary {
  return {
    totalFen: 0,
    totalCn: toChineseAmount(0),
    currency: "CNY",
    taxNote: null,
    declaredTotalFen: null,
    declaredTotalCn: null,
    confirmedByUser: false,
  };
}

function readSummary(db: DatabaseSync): PricingSummary {
  if (!hasTable(db, "pricing_summary")) return defaultSummary();
  const row = db.prepare("SELECT * FROM pricing_summary LIMIT 1").get() as
    Row | undefined;
  if (!row) return defaultSummary();
  return {
    totalFen: Number(row.total_amount_fen),
    totalCn: String(row.total_amount_cn),
    currency: String(row.currency),
    taxNote: text(row.tax_note),
    declaredTotalFen:
      row.declared_total_fen === null || row.declared_total_fen === undefined
        ? null
        : Number(row.declared_total_fen),
    declaredTotalCn: text(row.declared_total_cn),
    confirmedByUser: Number(row.confirmed_by_user) === 1,
  };
}

/** 合计与大写在库内重算；任何分项改动都会撤销报价确认。 */
function recount(db: DatabaseSync, stamp: string) {
  const id = projectId(db);
  const rows = db
    .prepare("SELECT amount_fen FROM pricing_item WHERE project_id=?")
    .all(id) as { amount_fen: number | null }[];
  const totalFen = rows.reduce(
    (sum, row) => sum + (row.amount_fen === null ? 0 : Number(row.amount_fen)),
    0,
  );
  if (!Number.isSafeInteger(totalFen))
    throw new Error("分项合计超出金额范围，请检查数量与单价。");
  const totalCn = toChineseAmount(totalFen);
  db.prepare(
    `INSERT INTO pricing_summary
       (project_id, total_amount_fen, total_amount_cn, currency, confirmed_by_user, updated_at)
     VALUES (?, ?, ?, 'CNY', 0, ?)
     ON CONFLICT(project_id) DO UPDATE SET
       total_amount_fen=excluded.total_amount_fen,
       total_amount_cn=excluded.total_amount_cn,
       confirmed_by_user=0,
       updated_at=excluded.updated_at`,
  ).run(id, totalFen, totalCn, stamp);
}

function validate(
  items: PricingItem[],
  summary: PricingSummary,
): PricingIssue[] {
  const issues: PricingIssue[] = [];
  if (!items.length)
    issues.push({ kind: "empty_items", message: "还没有报价分项，请先录入。" });
  for (const item of items) {
    if (item.quantity && !parseDecimalString(item.quantity))
      issues.push({
        kind: "invalid_quantity",
        fieldId: item.id,
        message: `「${item.name}」的数量不是合法十进制数字。`,
      });
    if (item.unitPrice && !parseDecimalString(item.unitPrice))
      issues.push({
        kind: "invalid_unit_price",
        fieldId: item.id,
        message: `「${item.name}」的单价不是合法十进制数字。`,
      });
    if (item.amountFen === null)
      issues.push({
        kind: "missing_amount",
        fieldId: item.id,
        message: `「${item.name}」的金额还没算出来，请补齐数量与单价。`,
      });
  }
  if (
    summary.declaredTotalFen !== null &&
    summary.declaredTotalFen !== summary.totalFen
  )
    issues.push({
      kind: "declared_total_mismatch",
      message: `申报总价与分项合计相差 ${formatFen(summary.declaredTotalFen - summary.totalFen)} 元。`,
      differenceFen: summary.declaredTotalFen - summary.totalFen,
    });
  if (!chineseAmountMatchesFen(summary.totalFen, summary.declaredTotalCn))
    issues.push({
      kind: "declared_cn_mismatch",
      message: `大写金额与小写合计不一致，应为「${summary.totalCn}」。`,
    });
  return issues;
}

function state(db: DatabaseSync): PricingState {
  const items = readItems(db);
  const summary = readSummary(db);
  const issues = validate(items, summary);
  if (items.length && tenderKindFromDatabase(db) === "construction") {
    const boq = constructionBoqBalance(
      constructionBoqLines(items),
      summary.totalFen,
    );
    if (boq)
      issues.push({
        kind: "construction_boq_mismatch",
        message: boq,
      });
  }
  const canConfirm = issues.length === 0;
  // 旧版曾允许错误的千位分隔和只有前缀的大写金额。
  if (!canConfirm) summary.confirmedByUser = false;
  return { items, summary, issues, canConfirm };
}

/** 只读状态：分项、程序算出的合计与大写、校验问题。 */
export function readPricing(folder: string): PricingState {
  return withProject(folder, (db) => state(db));
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = value.trim();
  return text ? text : null;
}

/** 新增或编辑分项。金额只由程序按「数量 × 单价」计算，不接受传入金额。 */
export function savePricingItem(
  folder: string,
  input: PricingItemInput,
): PricingState {
  return writePricingRows(folder, [input]);
}

export function appendPricingItems(folder: string, inputs: PricingItemInput[]) {
  if (
    !Array.isArray(inputs) ||
    !inputs.length ||
    inputs.some(
      (row) =>
        row.id ||
        !parseDecimalString(row.quantity) ||
        (row.unitPrice && !parseDecimalString(row.unitPrice)),
    )
  )
    throw new Error("请核对导入分项的数量和单价。");
  return writePricingRows(folder, inputs);
}

function writePricingRows(folder: string, inputs: PricingItemInput[]) {
  return withProject(folder, (db) => {
    const now = new Date().toISOString();
    const id = projectId(db);
    let nextOrder = Number(
      db
        .prepare(
          "SELECT COALESCE(MAX(sort_order),0)+1 AS next FROM pricing_item WHERE project_id=?",
        )
        .get(id)?.next,
    );
    const upsert = db.prepare(
      `INSERT INTO pricing_item
         (${ITEM_COLUMNS}, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, spec=excluded.spec, unit=excluded.unit,
         quantity=excluded.quantity, unit_price=excluded.unit_price,
         amount_fen=excluded.amount_fen, sort_order=excluded.sort_order,
         source=excluded.source, updated_at=excluded.updated_at`,
    );
    for (const input of inputs) {
      const name = input.name.trim();
      if (!name) throw new Error("分项名称不能为空。");
      if (name.length > 200) throw new Error("分项名称过长。");
      const quantity = clean(input.quantity);
      const unitPrice = clean(input.unitPrice);
      const existing = input.id
        ? (db
            .prepare(
              `SELECT ${ITEM_COLUMNS} FROM pricing_item WHERE id=? AND project_id=?`,
            )
            .get(input.id, id) as Row | undefined)
        : undefined;
      if (input.id && !existing) throw new Error("要修改的报价分项不存在。");
      const amountFen = multiplyToFen(quantity, unitPrice);
      if (
        amountFen === null &&
        parseDecimalString(quantity) &&
        parseDecimalString(unitPrice)
      )
        throw new Error("分项金额超出金额范围，请检查数量与单价。");
      const spec = clean(input.spec);
      const unit = clean(input.unit);
      const source =
        input.source ??
        (existing?.source as PricingItem["source"] | undefined) ??
        "user";
      const sortOrder = existing ? Number(existing.sort_order) : nextOrder++;
      upsert.run(
        existing ? String(existing.id) : randomUUID(),
        id,
        name,
        spec,
        unit,
        quantity,
        unitPrice,
        amountFen,
        sortOrder,
        source,
        now,
      );
    }
    touchProject(db, now);
    recount(db, now);
    syncPricingFields(folder, db, now);
    return state(db);
  });
}

export function deletePricingItem(
  folder: string,
  itemId: string,
): PricingState {
  return withProject(folder, (db) => {
    const now = new Date().toISOString();
    db.prepare("DELETE FROM pricing_item WHERE id=? AND project_id=?").run(
      itemId,
      projectId(db),
    );
    touchProject(db, now);
    recount(db, now);
    syncPricingFields(folder, db, now);
    return state(db);
  });
}

/** 填申报总价、样表大写金额与含税说明；空串表示清空。 */
export function setPricingDeclared(
  folder: string,
  input: PricingDeclaredInput,
): PricingState {
  return withProject(folder, (db) => {
    const now = new Date().toISOString();
    const id = projectId(db);
    const current = readSummary(db);
    // 字段缺席表示不改，传空串或 null 才是清空。
    let declaredTotalFen = current.declaredTotalFen;
    if (input.declaredTotal !== undefined) {
      declaredTotalFen = clean(input.declaredTotal)
        ? decimalToFen(input.declaredTotal)
        : null;
      if (clean(input.declaredTotal) && declaredTotalFen === null)
        throw new Error("申报总价不是合法的十进制金额。");
    }
    const declaredTotalCn =
      input.declaredTotalCn === undefined
        ? current.declaredTotalCn
        : clean(input.declaredTotalCn);
    const taxNote =
      input.taxNote === undefined ? current.taxNote : clean(input.taxNote);
    db.prepare(
      `INSERT INTO pricing_summary
         (project_id, total_amount_fen, total_amount_cn, currency,
          declared_total_fen, declared_total_cn, tax_note, confirmed_by_user, updated_at)
       VALUES (?, 0, ?, 'CNY', ?, ?, ?, 0, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         declared_total_fen=excluded.declared_total_fen,
         declared_total_cn=excluded.declared_total_cn,
         tax_note=excluded.tax_note,
         confirmed_by_user=0,
         updated_at=excluded.updated_at`,
    ).run(
      id,
      toChineseAmount(0),
      declaredTotalFen,
      declaredTotalCn,
      taxNote,
      now,
    );
    touchProject(db, now);
    recount(db, now);
    syncPricingFields(folder, db, now);
    return state(db);
  });
}

/** 只有在分项、合计、差额与大小写都通过后才确认报价。 */
export function confirmPricing(folder: string): PricingState {
  return withProject(folder, (db) => {
    const current = state(db);
    if (!current.canConfirm)
      throw new Error(current.issues[0]?.message ?? "报价还不能确认。");
    const now = new Date().toISOString();
    db.prepare(
      "UPDATE pricing_summary SET confirmed_by_user=1, updated_at=? WHERE project_id=?",
    ).run(now, projectId(db));
    syncPricingFields(folder, db, now);
    touchProject(db, now);
    return state(db);
  });
}
