/** 从两份 DOCX 独立读取标记及响应表，不依赖应用的分块或评分映射结果。 */
import { readFile } from "node:fs/promises";
import { strict as assert } from "node:assert";
import JSZip from "jszip";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";
const {
  module: { parseXml, descendants },
} = await runnerImport(
  fileURLToPath(
    new URL(
      "../apps/desktop/src/main/infra/openxml/xml-node.ts",
      import.meta.url,
    ),
  ),
  { configFile: false },
);
const [source, draft] = process.argv.slice(2);
if (!source || !draft || process.argv.length !== 4)
  throw new Error("请提供原始招标 DOCX 和导出草稿 DOCX。");
const nodes = (root, name) => descendants(root, "w:" + name);
const text = (node) =>
  nodes(node, "t")
    .map((t) => t.text)
    .join("")
    .replace(/\s+/gu, "");
async function read(path) {
  const zip = await JSZip.loadAsync(await readFile(path));
  return parseXml(await zip.file("word/document.xml").async("string"));
}
const marker = /^【[★▲]?评审项[1-9]\d*】/u;
const original = nodes(await read(source), "p")
  .map(text)
  .filter((s) => marker.test(s));
assert.ok(original.length, "原文未识别到独立评审项");
const result = await read(draft);
const tables = nodes(result, "tbl")
  .map((t) => nodes(t, "tr").map((row) => nodes(row, "tc").map(text)))
  .filter(
    (rows) =>
      rows[0]?.includes("技术和服务要求") && rows[0]?.includes("投标响应"),
  );
assert.equal(tables.length, 1, "应有且只有一张技术响应表");
const [header, ...rows] = tables[0];
assert.equal(rows.length, original.length, "响应行数与原文不符");
const index = header.indexOf("技术和服务要求");
for (const [i, row] of rows.entries()) {
  assert.equal(row.length, header.length, "表格列数不一致");
  assert.ok(
    row[index].startsWith(original[i]),
    "第 " + (i + 1) + " 行缺失原标记、顺序错误或首段有差异",
  );
}
const counts = header.map((name, i) => [
  name,
  rows.filter((r) => !r[i] || /【待(?:填写|复核)/u.test(r[i])).length,
]);
const responses = rows.map((row) => row[header.indexOf("投标响应")]);
const missing = /【待填写(?:：[^【】]*)?】/u;
const needsReview = /【待复核(?:：[^【】]*)?】/u;
const blank = responses.filter((value) => !value || missing.test(value)).length;
const review = responses.filter(
  (value) => needsReview.test(value) && !missing.test(value),
).length;
process.stdout.write(
  JSON.stringify(
    {
      rows: rows.length,
      responseCells: {
        blank,
        review,
        other: responses.length - blank - review,
      },
      pendingByColumn: Object.fromEntries(counts),
    },
    null,
    2,
  ),
);
