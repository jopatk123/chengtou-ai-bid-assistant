import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ExcelJS from "exceljs";
import { SINGLE_SCOPE_ID } from "@chengtou/contracts";
import {
  projectScopes,
  confirmScope,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import { previewRange } from "../../apps/desktop/src/main/modules/project/working-range";
import { extractTechnicalScores } from "../../apps/desktop/src/main/modules/outline/technical-scores";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { MAX_SOURCE_BYTES } from "../../apps/desktop/src/main/modules/ingest/source-format";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";

function fixture(name: string) {
  return resolve("resources/fixtures", name);
}

test("文本 PDF 拼出标题、段落与标段，页码行和部首码位都被处理", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-pdf-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("PDF 招标文件");
    const folder = store.projectFolder(id);
    const { sourceId } = await importSource(folder, fixture("tender-text.pdf"));
    await convertSource(folder, sourceId);
    store.open(id);
    const [source] = store.sources(id);
    expect(source).toMatchObject({ status: "converted", kind: "pdf" });
    expect(source.blocks.map(({ ordinal }) => ordinal)).toEqual(
      source.blocks.map((_, index) => index),
    );
    expect(source.blocks[0]).toMatchObject({
      kind: "heading",
      level: 1,
      text: "第一章 招标公告",
    });
    // 标段标题要是标题块，导入步骤才能从原文产生候选。
    expect(source.blocks).toContainEqual(
      expect.objectContaining({
        kind: "heading",
        level: 2,
        text: "第二标段：管网维护",
      }),
    );
    const texts = source.blocks.map(({ text }) => text);
    expect(texts.some((text) => /^第\s*\d+\s*页/u.test(text))).toBe(false);
    // PDF 文字层里的「⼈」「⺠」被还原成「人」「民」。
    expect(texts).toContain(
      "2.2 本项目不接受联合体投标，投标保证金为人民币 5 万元。",
    );
    const table = source.blocks.find((block) => block.kind === "table");
    expect(table).toMatchObject({
      page: 2,
      rows: [
        ["评分项", "分值", "评分标准"],
        ["巡检方案", "30", "方案完整、巡检频次满足要求"],
        ["应急响应", "20", "接到通知后 30 分钟内到场"],
      ],
    });
    const scope = projectScopes(folder);
    confirmScope(folder, scope.revision, scope.candidates[0].id);
    expect(
      extractTechnicalScores(previewRange(folder).copy).items,
    ).toMatchObject([
      { name: "巡检方案", points: 30, row: 2 },
      { name: "应急响应", points: 20, row: 3 },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("XLSX 每个工作表先出标题再出表格，合并单元格只在左上角取一次值", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-xlsx-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("XLSX 招标文件");
    const folder = store.projectFolder(id);
    const { sourceId } = await importSource(folder, fixture("tender.xlsx"));
    await convertSource(folder, sourceId);
    store.open(id);
    const [source] = store.sources(id);
    expect(source).toMatchObject({ status: "converted", kind: "xlsx" });
    expect(source.blocks.map(({ kind, text }) => [kind, text])).toEqual([
      ["heading", "技术评分表"],
      ["table", expect.stringContaining("评分项 | 分值 | 评分标准")],
      ["heading", "项目信息"],
      ["table", expect.stringContaining("项目名称 | 示例市政照明运维服务项目")],
    ]);
    confirmScope(folder, projectScopes(folder).revision, SINGLE_SCOPE_ID);
    expect(
      extractTechnicalScores(previewRange(folder).copy).items,
    ).toMatchObject([
      { name: "巡检方案", points: 30, row: 3 },
      { name: "应急响应", points: 20, row: 4 },
    ]);
    expect(source.blocks[1].rows).toEqual([
      ["技术评分表"],
      ["评分项", "分值", "评分标准"],
      ["巡检方案", "30", "方案完整、巡检频次满足要求"],
      ["应急响应", "20", "接到通知后 30 分钟内到场"],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("扫描件、损坏表格与旧格式都留下可处理的提示", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-bad-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("坏文件");
    const folder = store.projectFolder(id);
    const scanned = await importSource(folder, fixture("scanned.pdf"));
    await convertSource(folder, scanned.sourceId);
    const broken = join(root, "损坏.xlsx");
    writeFileSync(broken, "not a workbook");
    const corrupt = await importSource(folder, broken);
    await convertSource(folder, corrupt.sourceId);
    const legacy = join(root, "旧表格.xls");
    writeFileSync(legacy, "xls");
    await expect(importSource(folder, legacy)).rejects.toThrow(/XLSX/u);
    store.open(id);
    const sources = store.sources(id);
    expect(sources[0]).toMatchObject({
      status: "failed",
      generation: 0,
      kind: "pdf",
      error: expect.stringContaining("扫描件"),
      blocks: [],
    });
    expect(sources[1]).toMatchObject({
      status: "failed",
      generation: 0,
      kind: "xlsx",
      error: expect.stringContaining("表格"),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("超过上限的文件在登记之前就被拒绝", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-large-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("超大文件");
    const folder = store.projectFolder(id);
    const huge = join(root, "超大.docx");
    writeFileSync(huge, "x");
    truncateSync(huge, MAX_SOURCE_BYTES + 1);
    await expect(importSource(folder, huge)).rejects.toThrow(/256 MB/u);
    store.open(id);
    expect(store.sources(id)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Excel 截止时间不随时区偏移，空行不改变出处，超宽表格提示拆分", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-sheet-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("截止时间");
    const folder = store.projectFolder(id);
    const file = join(root, "时间.xlsx");
    await expect(importSource(folder, file)).rejects.toThrow("找不到源文件");
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("投标要求");
    sheet.getCell("A2").value = new Date("2026-12-31T17:30:00Z");
    sheet.getCell("B2").value = { formula: "1+1" };
    await book.xlsx.writeFile(file);
    await convertSource(folder, (await importSource(folder, file)).sourceId);
    expect(store.sources(id)[0].blocks[1].rows).toEqual([
      [],
      ["2026-12-31 17:30", "【公式无缓存值】"],
    ]);
    sheet.getCell(1, 101).value = "超出列数";
    await book.xlsx.writeFile(file);
    await convertSource(folder, (await importSource(folder, file)).sourceId);
    expect(store.sources(id)[1].error).toContain("拆分工作表");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
