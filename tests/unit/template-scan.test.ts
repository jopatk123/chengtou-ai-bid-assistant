import { expect, test } from "vitest";
import type { SourceBlock } from "@chengtou/contracts";
import { scanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-scan";

const chapters = [{ id: "c1", startBlock: 0, endBlock: 99 }];

function block(
  kind: SourceBlock["kind"],
  text: string,
  rows?: string[][],
): SourceBlock {
  return rows ? { ordinal: 0, kind, text, rows } : { ordinal: 0, kind, text };
}

test("标签后留空或只有占位符时算一个待填字段", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "项目名称："),
      block("paragraph", "投标人：＿＿＿＿"),
      block("paragraph", "法定代表人：        "),
    ],
    chapters,
  );
  expect(found.map((item) => item.name)).toEqual([
    "项目名称",
    "投标人",
    "法定代表人",
  ]);
  expect(found[0].subject).toBe("项目");
  expect(found[1].subject).toBe("投标人");
});

test("标签后已有内容的不算字段，避免把正文当成空位", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "致：福州海关缉私局"),
      block("paragraph", "地址：福州  鼓楼区"),
      block("table", "备注", [["备注"], ["保留说明＿＿元"], ["甲  乙"]]),
      block("paragraph", "本投标文件由我方编制。"),
    ],
    chapters,
  );
  expect(found).toEqual([]);
});

test("签章位标成人工，附件位标成附件", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "投标人（盖章）："),
      block("paragraph", "营业执照（复印件）："),
    ],
    chapters,
  );
  expect(found[0]).toMatchObject({
    name: "投标人",
    signature: true,
    fillBy: "manual",
  });
  expect(found[1]).toMatchObject({ kind: "attachment", fillBy: "ai" });
});

test("表格表头下的空单元格按列生成字段", () => {
  const found = scanTemplateFields(
    [
      block("table", "姓名 | 职务 | 备注", [
        ["姓名", "职务", "备注"],
        ["", "", ""],
        ["张三", "", ""],
      ]),
    ],
    chapters,
  );
  expect(found.map((item) => item.name)).toEqual([
    "姓名",
    "职务",
    "备注",
    "职务",
    "备注",
  ]);
  expect(found[0].context).toBe("姓名 | 职务 | 备注 · 姓名（第 1 行）");
  expect(found[1].context).toBe("姓名 | 职务 | 备注 · 职务（第 1 行）");
  expect(found[3].context).toBe("姓名 | 职务 | 备注 · 职务（第 2 行）");
});

test("勾选行给出选项并标成勾选类型", () => {
  const found = scanTemplateFields(
    [block("paragraph", "□ 我方承诺报价有效期为 90 天 □ 60 天")],
    chapters,
  );
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ kind: "checkbox", fillBy: "ai" });
  expect(found[0].options).toEqual(["我方承诺报价有效期为 90 天", "60 天"]);
});

test("不属于任何章节的块不产生字段", () => {
  const found = scanTemplateFields(
    [block("paragraph", "项目名称：")],
    [{ id: "c1", startBlock: 5, endBlock: 9 }],
  );
  expect(found).toEqual([]);
});

test("明确标签直接关联，模糊提示交给 AI，附件原句保留", () => {
  const fields = scanTemplateFields(
    [
      block(
        "paragraph",
        "我方参加（填写“项目名称”）项目（项目编号：　），由（填写“全名”）签署。",
      ),
      block("paragraph", "附：营业执照复印件"),
    ],
    chapters,
  );
  expect(fields.map((f) => f.name)).toEqual([
    "项目名称",
    "项目编号",
    "待识别·第2处",
    "营业执照复印件",
  ]);
  expect(fields[3].kind).toBe("attachment");
});
