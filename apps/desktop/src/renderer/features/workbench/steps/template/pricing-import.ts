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
  if (name < 0 || quantity < 0) return;
  return {
    name,
    quantity,
    spec: index(/^(规格型号|型号|规格)$/),
    unit: index(/^(单位|计量单位)$/),
    price: index(/^(单价|投标单价|含税单价)$/),
  };
}

export function parsePrices(table: PriceTable) {
  const header = table.rows.findIndex((row) => columns(row));
  const layout = columns(table.rows[header] ?? []);
  const items: PricingItemInput[] = [];
  const errors: string[] = [];
  if (!layout)
    return { items, errors: ["未识别表头，至少需要分项名称和数量。"] };
  for (const [i, row] of table.rows.entries()) {
    if (i <= header || !row.some((cell) => cell.trim())) continue;
    const read = (column: number) => row[column]?.trim() ?? "";
    const name = read(layout.name);
    if (
      /^(总计|合计|小计|报价合计|总价)[：:]?$/.test(
        name || row.find((cell) => cell.trim())?.trim() || "",
      )
    )
      continue;
    const quantity = read(layout.quantity);
    const unitPrice = table.tender ? "" : read(layout.price);
    if (
      !name ||
      name.length > 120 ||
      !parseDecimalString(quantity) ||
      (unitPrice && multiplyToFen(quantity, unitPrice) === null)
    ) {
      errors.push("第 " + (i + 1) + " 行，请核对名称、数量和单价。");
      continue;
    }
    items.push({
      name,
      quantity,
      unitPrice,
      spec: read(layout.spec),
      unit: read(layout.unit),
      source: table.tender ? "tender" : "user",
    });
  }
  return { items, errors };
}
