import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
  classifyBoqItem,
  constructionBoqBalance,
  constructionBoqLines,
  constructionCategoryTotals,
  replaceConstructionBoqTables,
} from "../../apps/desktop/src/main/modules/business/construction-boq";
import { constructionSummaryCells } from "../../apps/desktop/src/main/modules/business/item-prices";
import { buildConstructionFormatDocx } from "../../apps/desktop/src/main/modules/template/construction-format-docx";
import JSZip from "jszip";

test("已标价清单按措施、规费、税金和分部分项分类", () => {
  expect(classifyBoqItem("C30混凝土垫层")).toBe("分部分项");
  expect(classifyBoqItem("安全文明施工费")).toBe("措施");
  expect(classifyBoqItem("暂列金额")).toBe("其他");
  expect(classifyBoqItem("社会保险费")).toBe("规费");
  expect(classifyBoqItem("增值税")).toBe("税金");
  expect(classifyBoqItem("模板工程")).toBe("分部分项");
  expect(classifyBoqItem("脚手架搭拆")).toBe("分部分项");
  expect(classifyBoqItem("脚手架搭拆", "011701001001")).toBe("措施");
  expect(classifyBoqItem("挖一般土方", "010101001001")).toBe("分部分项");
});

test("缺综合单价时单价列留空，不用合价冒充", () => {
  const [line] = constructionBoqLines([
    {
      name: "挖一般土方",
      spec: "010101001001",
      unit: "m3",
      quantity: "100",
      unitPrice: "",
      amountFen: 500000,
    },
  ]);
  expect(line.unitPrice).toBe("—");
  expect(line.amount).toBe("5000.00");
  expect(line.category).toBe("分部分项");
});

test("明细行合计与投标总价不一致时给出核对说明", () => {
  const lines = constructionBoqLines([
    {
      name: "土方开挖",
      spec: "010101001001 挖一般土方",
      unit: "m3",
      quantity: "100",
      unitPrice: "50",
      amountFen: 500000,
    },
    {
      name: "安全文明施工费",
      quantity: "1",
      unitPrice: "2000",
      amountFen: 200000,
    },
    { name: "社会保险费", quantity: "1", unitPrice: "300", amountFen: 30000 },
    { name: "增值税", quantity: "1", unitPrice: "700", amountFen: 70000 },
  ]);
  expect(constructionCategoryTotals(lines).分部分项).toBe(500000);
  expect(constructionBoqBalance(lines, 800000)).toBeUndefined();
  expect(constructionBoqBalance(lines, 801000)).toMatch(/不一致/);
});

test("施工汇总表在没有同名五行时按已标价分类合计", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE pricing_item (name TEXT, spec TEXT, unit TEXT, quantity TEXT, unit_price TEXT, amount_fen INTEGER);",
  );
  db.exec(
    `INSERT INTO pricing_item (name, spec, unit, quantity, unit_price, amount_fen) VALUES
      ('土方开挖','010101001001','m3','10','100',100000),
      ('安全文明施工费',NULL,NULL,'1','2000',200000),
      ('暂列金额',NULL,NULL,'1','500',50000),
      ('社会保险费',NULL,NULL,'1','80',8000),
      ('增值税',NULL,NULL,'1','42',4200);`,
  );
  const cells = constructionSummaryCells(db, 362200);
  expect(cells.map((cell) => [cell.name, cell.value])).toEqual([
    ["分部分项工程", "1000.00"],
    ["措施项目", "2000.00"],
    ["其他项目", "500.00"],
    ["规费", "80.00"],
    ["税金", "42.00"],
    ["合计", "3622.00"],
  ]);
});

test("套打底稿有已标价明细时替换占位行，无明细时保留占位", async () => {
  const zip = await JSZip.loadAsync(await buildConstructionFormatDocx());
  const original = await zip.file("word/document.xml")!.async("string");
  expect(original).toContain("明细见招标平台已标价工程量清单");
  const filled = replaceConstructionBoqTables(original, [
    {
      category: "分部分项",
      seq: "1",
      code: "010101001001",
      name: "挖一般土方",
      unit: "m3",
      quantity: "100",
      unitPrice: "50.00",
      amount: "5000.00",
      amountFen: 500000,
    },
    {
      category: "措施",
      seq: "1",
      code: "—",
      name: "安全文明施工费",
      unit: "—",
      quantity: "1",
      unitPrice: "2000.00",
      amount: "2000.00",
      amountFen: 200000,
    },
  ]);
  expect(filled).toContain("挖一般土方");
  expect(filled).toContain("010101001001");
  expect(filled).toContain("安全文明施工费");
  expect(filled).toContain("5000.00");
  expect(filled).toMatch(
    /汇总内容[\s\S]*分部分项工程[\s\S]*5000\.00[\s\S]*措施项目[\s\S]*2000\.00/,
  );
  expect(filled).not.toContain("明细见招标平台已标价工程量清单");
  expect(replaceConstructionBoqTables(original, [])).toContain(
    "明细见招标平台已标价工程量清单",
  );
});

test("清单编码决定汇总分类，单列规费和税金计入总价，汇总行不重复套打", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE pricing_item(name TEXT, spec TEXT, amount_fen INTEGER);
  INSERT INTO pricing_item VALUES ('脚手架搭拆','011701001001',10000), ('规费',NULL,500), ('税金',NULL,900);`);
  expect(constructionSummaryCells(db, 11400).map((c) => c.value)).toEqual([
    undefined,
    "100.00",
    undefined,
    "5.00",
    "9.00",
    "114.00",
  ]);
  const lines = constructionBoqLines([
    { name: "脚手架搭拆", spec: "011701001001", amountFen: 10000 },
    { name: "规费", amountFen: 500 },
    { name: "税金", amountFen: 900 },
  ]);
  expect(constructionBoqBalance(lines, 11400)).toBeUndefined();
  expect(
    constructionBoqBalance(
      constructionBoqLines([
        { name: "增值税", amountFen: 900 },
        { name: "税金", amountFen: 900 },
      ]),
      1800,
    ),
  ).toMatch(/不一致/);
  db.close();
});
