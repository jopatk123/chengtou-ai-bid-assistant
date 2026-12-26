import {
  parseDecimalString,
  multiplyToFen,
  type PricingItemInput,
  type SourceBlock,
} from "@chengtou/contracts";

export type PriceTable = { label: string; rows: string[][]; tender: boolean };

export function priceTables(
  blocks: SourceBlock[],
  source: string,
  tender: boolean,
) {
  let heading = "";
  const tables: PriceTable[] = [];
  for (const block of blocks) {
    if (block.kind === "heading") heading = block.text;
    if (block.rows?.some((row) => columns(row)))
      tables.push({
        label: [source, heading, "表 " + (block.ordinal + 1)]
          .filter(Boolean)
          .join(" · "),
        rows: block.rows!,
        tender,
      });
  }
  return tables;
}

function columns(row: string[]) {
  const keys = row.map((value) =>
    value.replace(/\s/g, "").replace(/[（(]元[）)]$/, ""),
  );
  const index = (pattern: RegExp) => keys.findIndex((key) => pattern.test(key));
  const name = index(
    /^(分项名称|名称|分项|采购内容|项目名称|货物名称|服务名称|品目名称|报价项目|产品名称)$/,
  );
  const quantity = index(/^(数量|采购数量|工程量)$/);
  const amount = index(/^(合价|金额|投标合价|综合合价)$/);
  const price = index(/^(单价|投标单价|含税单价|综合单价)$/);
  if (name < 0) return;
  if (quantity < 0 && amount < 0) return;
  return {
    name,
    quantity,
    spec: index(/^(规格型号|型号|规格|项目特征)$/),
    unit: index(/^(单位|计量单位)$/),
    price,
    code: index(/^(项目编码|清单编码|编码)$/),
    amount,
  };
}

export function parsePrices(table: PriceTable) {
  const header = table.rows.findIndex((row) => columns(row));
  const layout = columns(table.rows[header] ?? []);
  const items: PricingItemInput[] = [];
  const errors: string[] = [];
  if (!layout)
    return { items, errors: ["未识别表头，至少需要项目名称和工程量或合价。"] };
  for (const [i, row] of table.rows.entries()) {
    if (i <= header || !row.some((cell) => cell.trim())) continue;
    const read = (column: number) =>
      column < 0 ? "" : (row[column]?.trim() ?? "");
    const name = read(layout.name);
    if (
      /^(总计|合计|小计|报价合计|总价)[：:]?$/.test(
        name || row.find((cell) => cell.trim())?.trim() || "",
      )
    )
      continue;
    const amount = table.tender ? "" : read(layout.amount);
    const quantity =
      read(layout.quantity) ||
      (amount && parseDecimalString(amount) ? "1" : "");
    const unitPrice = table.tender
      ? ""
      : read(layout.price) ||
        (quantity === "1" && parseDecimalString(amount) ? amount : "");
    if (
      !name ||
      name.length > 200 ||
      !parseDecimalString(quantity) ||
      (unitPrice && multiplyToFen(quantity, unitPrice) === null)
    ) {
      errors.push("第 " + (i + 1) + " 行，请核对名称、数量和单价。");
      continue;
    }
    const spec = [read(layout.code), read(layout.spec)]
      .filter(Boolean)
      .join(" ")
      .slice(0, 2000);
    items.push({
      name,
      quantity,
      unitPrice,
      spec: spec || undefined,
      unit: read(layout.unit) || undefined,
      source: table.tender ? "tender" : "user",
    });
  }
  return { items, errors };
}
