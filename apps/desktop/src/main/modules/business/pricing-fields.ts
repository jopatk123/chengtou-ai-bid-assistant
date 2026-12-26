import { constructionSummaryCells, priceCells } from "./item-prices";
import type { DatabaseSync } from "node:sqlite";
import { formatFen } from "@chengtou/contracts";
import {
  readFieldRows,
  writeFieldsSidecar,
  type FieldRow,
} from "../template/template-field-sidecar";
import { readTemplateSummaryFromDatabase } from "../template/template-read";
import { dropDependencies } from "../dependencies/dependency";

// 不把未确认的投标金额交给模型猜测。
export function isBidPrice(row: FieldRow) {
  return /分项报价合计|投标总价|投标报价|投标总金额|投标单价|^单价(?:[（(]|$)/.test(
    String(row.name).replace(/\s/g, ""),
  );
}

// 只识别明确指整份投标总价的文本位，排除限价、分项、分包、折扣与其他单位。
export function totalField(row: FieldRow) {
  if (row.signature === 1 || row.kind !== "text") return;
  // 兼容旧项目扫描时被去掉的括号和单位。表格上下文可能包含其他列，不能借用相邻列的单位。
  const original = String(row.context ?? "")
    .split(/[：:]/)[0]
    .trim();
  const legacy =
    original.replace(/[（(][^)）]*[)）]/g, "").replace(/\s/g, "") === row.name;
  const name = (legacy ? original : String(row.name))
    .replace(/\s/g, "")
    .replaceAll("（", "(")
    .replaceAll("）", ")");
  if (
    !/^(?:投标总价|投标总报价|投标报价总额|投标报价合计|投标总金额|投标报价(?=\((?:大写|小写)\)))(?:\((?:大写|小写|元)\)|大写|小写)?(?:\(元\))?$/.test(
      name,
    )
  )
    return;
  return name.includes("大写") ? "cn" : "amount";
}

export function syncPricingFields(
  folder: string,
  db: DatabaseSync,
  stamp: string,
) {
  const template = readTemplateSummaryFromDatabase(db);
  if (!template) return;
  const summary = db
    .prepare(
      "SELECT confirmed_by_user,total_amount_fen,total_amount_cn FROM pricing_summary LIMIT 1",
    )
    .get();
  const confirmed =
    summary?.confirmed_by_user === 1 && template.status === "confirmed";
  const changed: string[] = [];
  const fields = readFieldRows(db, template.id);
  const serviceTable = fields.some((f) =>
    String(f.context).startsWith("序号 | 技术服务项目 | "),
  );
  const constructionTable = fields.some((f) =>
    String(f.context).startsWith("序号 | 汇总内容 | 金额（元）"),
  );
  const cells = serviceTable
    ? priceCells(db, template.id, Number(summary?.total_amount_fen))
    : constructionTable
      ? constructionSummaryCells(db, Number(summary?.total_amount_fen))
      : undefined;
  const unique = cells?.every(
    (c) => fields.filter((f) => f.context === c.context).length === 1,
  );
  for (const row of fields) {
    const line = cells?.find((c) => c.context === row.context);
    if (
      serviceTable &&
      line &&
      !row.signature &&
      row.kind === "text" &&
      !JSON.parse(String(row.manual_keys ?? "[]")).includes("name")
    ) {
      const name = line.name === "合计" ? "分项报价合计（元）" : "单价（元）";
      if (row.name !== name)
        db.prepare("UPDATE template_field SET name=? WHERE id=?").run(
          name,
          row.id,
        );
    }
    const type = totalField(row);
    if (
      row.status === "na" ||
      row.status === "stale" ||
      (!type && !line) ||
      row.signature ||
      row.kind !== "text" ||
      (row.value_source && row.value_source !== "rule")
    )
      continue;
    if (!confirmed && row.value_source !== "rule") continue;
    const value = line
      ? confirmed && unique && line.value
        ? JSON.stringify(line.value)
        : null
      : confirmed
        ? JSON.stringify(
            type === "cn"
              ? String(summary.total_amount_cn)
              : formatFen(Number(summary.total_amount_fen)),
          )
        : null;
    if ((row.value_json ?? null) === value) continue;
    db.prepare(
      "UPDATE template_field SET value_json=?,value_source=?,status=?,unresolved_reason=NULL,version=version+1,updated_at=? WHERE id=?",
    ).run(
      value,
      value !== null ? "rule" : null,
      value !== null ? "filled" : "pending",
      stamp,
      row.id,
    );
    changed.push(String(row.id));
  }
  if (changed.length) {
    dropDependencies(db, "template_field", changed);
    writeFieldsSidecar(db, folder, template.id);
  }
}
