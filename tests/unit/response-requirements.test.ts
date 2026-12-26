import { expect, test } from "vitest";
import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";
import { extractResponseRequirements } from "../../apps/desktop/src/main/response-requirements";

function copy(...files: SourceBlock[][]): WorkingCopy {
  return {
    scopeId: "A",
    name: "一标段",
    revision: "r",
    addendumDecisions: [],
    files: files.map((blocks, index) => ({
      id: String(index),
      name: "招标文件",
      generation: 2,
      blocks,
    })),
  };
}
const paragraph = (ordinal: number, text: string): SourceBlock => ({
  kind: "paragraph",
  ordinal,
  text,
});
const heading = (ordinal: number, text: string): SourceBlock => ({
  kind: "heading",
  ordinal,
  text,
});

test("逐条保留明示章节原文，归属在新标题、断点和文件边界结束", () => {
  const requirements = extractResponseRequirements(
    copy(
      [
        heading(0, "第二章 投标文件编制要求"),
        paragraph(1, "须提交正本一份。\n副本可用复印件。"),
        heading(2, "交付要求"),
        paragraph(3, "提交验收报告。"),
        heading(4, "响应文件格式要求"),
        paragraph(7, "提供维修记录。"),
        heading(8, "响应文件要求"),
      ],
      [
        paragraph(9, "不属于前一份文件。"),
        paragraph(10, "响应文件要求：附目录。"),
      ],
    ),
  );
  expect(
    requirements.map(({ text, source }) => [
      text,
      source.fileId,
      source.ordinal,
    ]),
  ).toEqual([
    ["须提交正本一份。", "0", 1],
    ["副本可用复印件。", "0", 1],
    ["附目录。", "1", 10],
  ]);
});
test("只从明确的键值和表头列提取，出处指向实际数据行", () => {
  const requirements = extractResponseRequirements(
    copy([
      {
        kind: "table",
        ordinal: 2,
        text: "",
        rows: [
          ["交付要求", "按时交付"],
          ["投标文件要求", "须盖章"],
        ],
      },
      {
        kind: "table",
        ordinal: 3,
        text: "",
        rows: [
          ["备注", "响应文件格式要求"],
          ["内部备注", "A4 纸"],
        ],
      },
    ]),
  );
  expect(requirements.map(({ text, source }) => [text, source.row])).toEqual([
    ["须盖章", 2],
    ["A4 纸", 2],
  ]);
});
test("空标题和无关条款不能生成有效结果", () => {
  expect(() =>
    extractResponseRequirements(
      copy([paragraph(0, "交付要求：提交月报"), heading(1, "响应文件要求")]),
    ),
  ).toThrow("核对原文");
});

test("前附表拆行保留文件类型、否定词、XML 和技术页数，出处仍可定位", () => {
  const clauses = extractResponseRequirements(
    copy([
      paragraph(1, "资格文件：要求提交；"),
      paragraph(2, "技术文件： 要求 提交；"),
      paragraph(3, "商务文件： 不要求提交；"),
      heading(
        4,
        "26. 20.1 其中， 要求 提交已标价工程量清单 XML 电子文档；已标价工程量",
      ),
      heading(5, "3.技术文件页数原则上不超过 200 页。"),
      paragraph(6, "如要求提交已标价工程量清单 XML 电子文档，请核对。"),
    ]),
  );
  expect(clauses.map((c) => [c.source.ordinal, c.text])).toEqual([
    [1, "资格文件：要求提交；"],
    [2, "技术文件： 要求 提交；"],
    [3, "商务文件： 不要求提交；"],
    [4, "要求 提交已标价工程量清单 XML 电子文档"],
    [5, "3.技术文件页数原则上不超过 200 页。"],
  ]);
});
