import { extractTemplateBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import { scanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-scan";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import JSZip from "jszip";
import {
  documentBlockRanges,
  escapeWordText,
  renderBusinessDraft,
  tableCellTargets,
} from "../../apps/desktop/src/main/modules/business/business-fill-docx";

const body = (inner: string) =>
  `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${inner}</w:body></w:document>`;

async function blankWithRels(inner: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file("document.xml", body(inner));
  zip.folder("word/_rels")?.file(
    "document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

test("顶层段落与表格按文档顺序编号，表格里的嵌套段落不另成块", () => {
  const xml = body(
    "<w:p><w:r><w:t>投标文件</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>项目编号：</w:t></w:r></w:p>" +
      "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>姓名</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
      "<w:p><w:pPr/><w:r><w:t>投标函</w:t></w:r></w:p>",
  );
  const ranges = documentBlockRanges(xml);
  expect(ranges.map((item) => item.kind)).toEqual([
    "paragraph",
    "paragraph",
    "table",
    "paragraph",
  ]);
  expect(ranges.map((item) => item.ordinal)).toEqual([0, 1, 2, 3]);
  // 段落的插入点在自身的 </w:p> 之前，表格没有可插入的段落位置。
  expect(xml.slice(ranges[1].insertAt)).toContain("</w:p>");
  expect(
    xml.slice(ranges[1].start, ranges[1].insertAt).endsWith("</w:r>"),
  ).toBe(true);
  expect(ranges.every((item) => item.end > item.start)).toBe(true);
});

test("表格单元格给出行列坐标与首段写入点，占位 run 可清除", () => {
  const xml = body(
    "<w:tbl>" +
      "<w:tr><w:tc><w:p><w:r><w:t>姓名</w:t></w:r></w:p></w:tc>" +
      "<w:tc><w:p><w:r><w:t>职务</w:t></w:r></w:p></w:tc></w:tr>" +
      "<w:tr><w:tc><w:p><w:r><w:t>＿＿</w:t></w:r></w:p></w:tc>" +
      "<w:tc><w:p></w:p></w:tc></w:tr>" +
      "</w:tbl>",
  );
  const table = documentBlockRanges(xml)[0];
  const cells = tableCellTargets(xml, table);
  expect(cells).toHaveLength(4);
  expect(cells.map((cell) => [cell.row, cell.column, cell.text])).toEqual([
    [0, 0, "姓名"],
    [0, 1, "职务"],
    [1, 0, "＿＿"],
    [1, 1, ""],
  ]);
  expect(cells[2].clearRuns.length).toBe(1);
  expect(cells[3].clearRuns.length).toBe(0);
  expect(xml.slice(cells[3].insertAt, cells[3].insertAt + 6)).toBe("</w:p>");
});

test("自闭合段落与不闭合标签", () => {
  expect(documentBlockRanges(body("<w:p/><w:p><w:r/></w:p>"))).toHaveLength(2);
  expect(() => documentBlockRanges(body("<w:p><w:r/>"))).toThrow(/不闭合/);
  expect(() => documentBlockRanges("<w:document/>")).toThrow(/w:body/);
});

test("值按纯文本转义，不解释 WordML 标记", () => {
  expect(escapeWordText("A & <B> \"C\" 'D'")).toBe(
    "A &amp; &lt;B&gt; &quot;C&quot; &apos;D&apos;",
  );
});

test.each(["<w:p></w:p>", "<w:p/>", '<w:p w:rsidR="12345678" />'])(
  "表格空单元格 %s 按原句写入并清掉占位符",
  async (empty) => {
    const zip = new JSZip();
    zip.file(
      "word/document.xml",
      body(
        "<w:p><w:r><w:t>法定代表人身份证明</w:t></w:r></w:p>" +
          "<w:tbl>" +
          "<w:tr><w:tc><w:p><w:r><w:t>姓名</w:t></w:r></w:p></w:tc>" +
          "<w:tc><w:p><w:r><w:t>职务</w:t></w:r></w:p></w:tc></w:tr>" +
          "<w:tr><w:tc><w:p><w:r><w:t>＿＿</w:t></w:r></w:p></w:tc>" +
          `<w:tc>${empty}</w:tc></w:tr>` +
          "</w:tbl>",
      ),
    );
    const blank = await zip.generateAsync({ type: "nodebuffer" });
    const result = await renderBusinessDraft(
      blank,
      [
        {
          id: "f1",
          chapter_id: "c1",
          name: "姓名",
          context: "姓名 | 职务 · 姓名（第 1 行）",
          status: "filled",
          value_json: JSON.stringify("王五"),
          signature: 0,
          kind: "text",
        },
        {
          id: "f2",
          chapter_id: "c1",
          name: "职务",
          context: "姓名 | 职务 · 职务（第 1 行）",
          status: "filled",
          value_json: JSON.stringify("总监"),
          signature: 0,
          kind: "text",
        },
      ],
      [{ id: "c1", startBlock: 0, endBlock: 2 }],
    );
    expect(result.filled).toBe(2);
    expect(result.skipped).toEqual([]);
    const out = await JSZip.loadAsync(result.output);
    const xml = await out.file("word/document.xml")!.async("string");
    expect(xml).toContain("王五");
    expect(xml).toMatch(
      /<w:tc><w:p[^>]*><w:r><w:t [^>]*>总监<\/w:t><\/w:r><\/w:p><\/w:tc>/,
    );
    expect(xml).not.toContain("＿＿");
    expect(xml).toMatch(/<w:tbl>[\s\S]*王五[\s\S]*总监[\s\S]*<\/w:tbl>/);
  },
);

test("附件字段按 image_ids 嵌入行内图并登记关系", async () => {
  const blank = await blankWithRels(
    "<w:p><w:r><w:t>营业执照复印件：</w:t></w:r></w:p>",
  );
  const png = readFileSync(resolve("resources/brand/logo-mark.png"));
  const result = await renderBusinessDraft(
    blank,
    [
      {
        id: "a1",
        chapter_id: "c1",
        name: "营业执照复印件",
        context: "营业执照复印件：",
        status: "filled",
        value_json: JSON.stringify("已附"),
        image_ids_json: JSON.stringify(["img-1"]),
        signature: 0,
        kind: "attachment",
      },
    ],
    [{ id: "c1", startBlock: 0, endBlock: 1 }],
    () => [{ id: "img-1", bytes: png }],
  );
  expect(result.filled).toBe(1);
  expect(result.skipped).toEqual([]);
  const out = await JSZip.loadAsync(result.output);
  const xml = await out.file("word/document.xml")!.async("string");
  expect(xml).toContain('r:embed="rIdFill1"');
  expect(xml).toContain("<w:drawing>");
  expect(xml).toContain("xmlns:pic=");
  expect(out.file("word/media/fill-1.png")).toBeTruthy();
  const rels = await out.file("word/_rels/document.xml.rels")!.async("string");
  expect(rels).toContain('Id="rIdFill1"');
  expect(rels).toContain('Target="media/fill-1.png"');
  const types = await out.file("[Content_Types].xml")!.async("string");
  expect(types).toContain('Extension="png"');
});

test("跨列表题与纵向合并不改变后续空格归属，已有备注原样保留", async () => {
  const cell = (text: string, props = "") =>
    `<w:tc><w:tcPr>${props}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const blank = await blankWithRels(`<w:tbl>
 <w:tr>${cell("人员表", '<w:gridSpan w:val="3"/>')}</w:tr>
 <w:tr>${cell("采购包")}${cell("姓名")}${cell("备注")}</w:tr>
 <w:tr>${cell("一", '<w:vMerge w:val="restart"/>')}${cell("甲")}${cell("说明＿＿元")}</w:tr>
 <w:tr>${cell("", "<w:vMerge/>")}${cell("乙")}${cell("")}</w:tr>
 </w:tbl>`);
  const chapters = [{ id: "c1", startBlock: 0, endBlock: 1 }];
  const fields = scanTemplateFields(
    await extractTemplateBlocks(blank),
    chapters,
  );
  expect(fields.map((f) => f.name)).toEqual(["备注"]);
  const result = await renderBusinessDraft(
    blank,
    [
      {
        id: "1",
        chapter_id: "c1",
        name: "备注",
        context: fields[0].context,
        status: "filled",
        kind: "text",
        signature: 0,
        value_json: JSON.stringify("补充说明"),
      },
    ],
    chapters,
  );
  expect(result.skipped).toEqual([]);
  const [table] = await extractTemplateBlocks(result.output);
  expect(table.rows?.[2][2]).toBe("说明＿＿元");
  expect(table.rows?.[3][1]).toBe("乙");
  expect(table.rows?.[3][2]).toBe("补充说明");
});

test("同章同表头遇到域时留空，后表不会误用前表的值", async () => {
  const table = (content: string) =>
    `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>姓名</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p>${content}</w:p></w:tc></w:tr></w:tbl>`;
  const blank = await blankWithRels(
    table('<w:fldSimple w:instr="DATE"/>') + table(""),
  );
  const chapters = [{ id: "c", startBlock: 0, endBlock: 2 }];
  const fields = scanTemplateFields(
    await extractTemplateBlocks(blank),
    chapters,
  );
  expect(fields).toHaveLength(2);
  const result = await renderBusinessDraft(
    blank,
    fields.map((field, i) => ({
      id: String(i),
      chapter_id: "c",
      name: field.name,
      kind: "text",
      context: field.context,
      status: "filled",
      signature: 0,
      value_json: JSON.stringify(i ? "后表" : "前表"),
    })),
    chapters,
  );
  expect(result.skipped.map((item) => item.fieldId)).toEqual(["0"]);
  const xml = await (
    await JSZip.loadAsync(result.output)
  )
    .file("word/document.xml")!
    .async("string");
  expect(xml).not.toContain("前表");
  expect(xml).toContain("后表");
});

test("段内多空、跨 run 填写提示和全称签章分开处理", async () => {
  const blank = await blankWithRels(
    [
      "投标人：（全称并加盖单位公章）",
      "项目名称：（由投</w:t></w:r><w:r><w:t>标人填写）",
      "负责人：　身份证号：　手机：",
      "日期： 年 月 日",
      "※注意：",
      "1.2涉及投标人“加盖单位公章”：",
    ]
      .map((t) => "<w:p><w:r><w:t>" + t + "</w:t></w:r></w:p>")
      .join(""),
  );
  const chapters = [{ id: "c", startBlock: 0, endBlock: 7 }];
  const fields = scanTemplateFields(
    await extractTemplateBlocks(blank),
    chapters,
  );
  expect(fields.map((f) => f.name)).toEqual([
    "投标人",
    "投标人（签章）",
    "项目名称",
    "负责人",
    "身份证号",
    "手机",
    "日期",
  ]);
  const result = await renderBusinessDraft(
    blank,
    fields.map((f, i) => ({
      id: String(i),
      chapter_id: "c",
      context: f.context,
      name: f.name,
      status: "filled",
      signature: Number(f.signature),
      kind: f.kind,
      value_json: JSON.stringify(
        ["A&B", "", "工程", "李", "123", "456", "2026年1月1日"][i],
      ),
    })),
    chapters,
  );
  expect(result.filled).toBe(6);
  expect(result.skipped).toHaveLength(1);
  const text = (await extractTemplateBlocks(result.output)).map((b) =>
    b.text.replace(/\s/g, ""),
  );
  expect(text.slice(0, 4)).toEqual([
    "投标人：A&B（全称并加盖单位公章）",
    "项目名称：工程",
    "负责人：李身份证号：123手机：456",
    "日期：2026年1月1日",
  ]);
});

test("全称和公章同时不适用时原句只写一次说明", async () => {
  const blank = await blankWithRels(
    "<w:p><w:r><w:t>投标人：（全称并加盖单位公章）</w:t></w:r></w:p>",
  );
  const chapters = [{ id: "c", startBlock: 0, endBlock: 1 }];
  const fields = scanTemplateFields(
    await extractTemplateBlocks(blank),
    chapters,
  );
  const result = await renderBusinessDraft(
    blank,
    fields.map((f, i) => ({
      id: String(i),
      chapter_id: "c",
      context: f.context,
      name: f.name,
      status: "na",
      signature: Number(f.signature),
      kind: f.kind,
      na_reason: "无需此项",
    })),
    chapters,
  );
  expect(result.na).toBe(2);
  expect(
    (await extractTemplateBlocks(result.output))[0].text.match(/无需此项/g),
  ).toHaveLength(1);
});
