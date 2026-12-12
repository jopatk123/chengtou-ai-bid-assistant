import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { Buffer } from "node:buffer";
import ExcelJS from "exceljs";

/**
 * 生成 `resources/fixtures/tender-text.pdf` 与 `tender.xlsx`。
 *
 * 两份样本都只用编造的市政照明项目文字，不含任何真实项目、公司或个人数据。
 * PDF 借 Electron 打印，保证文字层是真实的中文嵌入字体而不是手写 PDF 结构；
 * 表格用 exceljs 写入，含一处合并单元格。
 *
 * 用法：`node scripts/make-source-fixtures.mjs`
 */

const fixtures = resolve(process.cwd(), "resources/fixtures");

const html = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  body { font-family: "PingFang SC", "Songti SC", serif; font-size: 12pt; line-height: 1.6; margin: 24mm 20mm; }
  h1 { font-size: 15pt; margin: 0 0 8pt; }
  p { margin: 0 0 8pt; text-indent: 0; }
  .page-break { page-break-before: always; }
  table { width: 100%; border-collapse: collapse; margin: 8pt 0; }
  td, th { border: 1px solid #444; padding: 4pt 6pt; font-size: 10.5pt; }
</style></head>
<body>
<h1>第一章 招标公告</h1>
<p>本项目为示例市政照明运维服务项目，服务期限 12 个月。投标人应在投标截止时间前递交投标文件。</p>
<h1>第二章 投标人须知</h1>
<p>2.1 投标人应具备独立法人资格，并具有有效的营业执照。</p>
<p>2.2 本项目不接受联合体投标，投标保证金为人民币 5 万元。</p>
<h1>第二标段：管网维护</h1>
<p>本标段包含管网巡检与维护，具体要求见采购需求。</p>
<div class="page-break"></div>
<h1>第三章 评标办法</h1>
<p>技术评分共 100 分，其中巡检方案 30 分，应急响应 20 分。</p>
<table>
<tr><th>评分项</th><th>分值</th><th>评分标准</th></tr>
<tr><td>巡检方案</td><td>30</td><td>方案完整、巡检频次满足要求</td></tr>
<tr><td>应急响应</td><td>20</td><td>接到通知后 30 分钟内到场</td></tr>
</table>
</body></html>`;

async function writeXlsx() {
  const workbook = new ExcelJS.Workbook();
  const scores = workbook.addWorksheet("技术评分表");
  scores.mergeCells("A1:C1");
  scores.getCell("A1").value = "技术评分表";
  scores.addRow(["评分项", "分值", "评分标准"]);
  scores.addRow(["巡检方案", 30, "方案完整、巡检频次满足要求"]);
  scores.addRow(["应急响应", 20, "接到通知后 30 分钟内到场"]);
  scores.getColumn(1).width = 18;
  const info = workbook.addWorksheet("项目信息");
  info.addRow(["项目名称", "示例市政照明运维服务项目"]);
  info.addRow(["采购方式", "公开招标"]);
  info.addRow(["服务期限", "12 个月"]);
  const buffer = await workbook.xlsx.writeBuffer();
  writeFileSync(join(fixtures, "tender.xlsx"), Buffer.from(buffer));
  process.stdout.write("已写入 tender.xlsx\n");
}

async function printPdf(source, outFile, withFooter) {
  // Electron 的临时入口必须放在仓库内，`require("electron")` 才能解析到本仓库的依赖。
  const work = resolve(process.cwd(), "test-results/fixture-tmp");
  mkdirSync(work, { recursive: true });
  const htmlPath = join(work, source.name);
  writeFileSync(htmlPath, source.html, "utf8");
  const main = `
const { app, BrowserWindow } = require("electron");
const { writeFileSync } = require("node:fs");
const [htmlPath, out, footer] = process.argv.slice(-3);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 794, height: 1123 });
  await win.loadFile(htmlPath);
  const pdf = await win.webContents.printToPDF({
    printBackground: false,
    pageSize: "A4",
    displayHeaderFooter: footer === "1",
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="font-size:8pt;width:100%;text-align:center">第 <span class="pageNumber"></span> 页 共 <span class="totalPages"></span> 页</div>',
  });
  writeFileSync(out, pdf);
  app.quit();
});
`;
  const mainPath = join(work, "main.cjs");
  writeFileSync(mainPath, main, "utf8");
  const electron = resolve(process.cwd(), "node_modules/.bin/electron");
  // 有些环境把 Electron 当纯 Node 跑；打印 PDF 必须关掉这个开关。
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const output = join(fixtures, outFile);
  const result = spawnSync(
    electron,
    [mainPath, htmlPath, output, withFooter ? "1" : "0"],
    { stdio: "inherit", env },
  );
  if (result.status !== 0)
    throw new Error(`Electron 打印 PDF 失败：${result.status}`);
  process.stdout.write(`已写入 ${outFile}\n`);
}

async function writePdfs() {
  await printPdf({ name: "tender.html", html }, "tender-text.pdf", true);
  // 只有空白版式、没有文字层：模拟扫描件，用来验证"读不出文字"的提示。
  await printPdf(
    { name: "scanned.html", html: "<html><body></body></html>" },
    "scanned.pdf",
    false,
  );
  rmSync(resolve(process.cwd(), "test-results/fixture-tmp"), {
    recursive: true,
    force: true,
  });
}

await writeXlsx();
await writePdfs();
