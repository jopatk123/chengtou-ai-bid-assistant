import { expect, test } from "vitest";
import type { SourceBlock } from "@chengtou/contracts";
import { scanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-scan";
import { paragraphSlots } from "../../apps/desktop/src/main/modules/template/paragraph-slots";

const chapters = [{ id: "c1", startBlock: 0, endBlock: 99 }];

function block(
  kind: SourceBlock["kind"],
  text: string,
  rows?: string[][],
): SourceBlock {
  return rows ? { ordinal: 0, kind, text, rows } : { ordinal: 0, kind, text };
}

test("全角下划线空位覆盖冒号后整段，回填时替换而不是追加", () => {
  const slots = paragraphSlots("投标总价（小写）：＿＿＿＿＿＿");
  expect(slots).toHaveLength(1);
  expect(slots[0].start).toBeGreaterThan(0);
  expect(slots[0].end).toBe("投标总价（小写）：＿＿＿＿＿＿".length);
});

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

test("带全角句点的条款标题不算字段", () => {
  const found = scanTemplateFields(
    [block("paragraph", "4．如中标，我方承诺：")],
    chapters,
  );
  expect(found).toEqual([]);
});

test("套打表按行名识别约定内容和基本情况", () => {
  const found = scanTemplateFields(
    [
      block("table", "附录", [
        ["序号", "项目内容", "合同条款号", "约定内容"],
        ["1", "计划工期", "1.1.4.3", ""],
        ["2", "缺陷责任期", "15.2", ""],
      ]),
      block("table", "基本情况", [
        ["项目", "内容"],
        ["投标人名称", ""],
      ]),
    ],
    chapters,
  );
  expect(found.map((item) => item.name)).toEqual([
    "计划工期",
    "缺陷责任期",
    "投标人名称",
  ]);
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

test("标签保留业绩合同金额万元单位，未标明或元不改写成万元", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "滨江工程业绩合同金额（万元）："),
      block("paragraph", "滨江工程业绩合同金额："),
      block("paragraph", "滨江工程业绩合同金额（元）："),
      block("paragraph", "滨江工程业绩合同金额(万元)：＿＿＿＿"),
    ],
    chapters,
  );
  expect(found.map((item) => [item.name, item.kind])).toEqual([
    ["滨江工程业绩合同金额（万元）", "text"],
    ["滨江工程业绩合同金额", "text"],
    ["滨江工程业绩合同金额（元）", "text"],
    ["滨江工程业绩合同金额(万元)", "text"],
  ]);
});

test("复印件和证明材料识别为附件，证书文字属性保持文本", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "安全生产许可证复印件："),
      block("paragraph", "滨江工程业绩证明材料："),
      block("paragraph", "资质证书编号："),
      block("paragraph", "资质证书发证机关："),
      block("paragraph", "资质证书有效期至："),
      block("paragraph", "安全生产许可证编号："),
    ],
    chapters,
  );
  expect(found.map((item) => [item.name, item.kind, item.signature])).toEqual([
    ["安全生产许可证复印件", "attachment", false],
    ["滨江工程业绩证明材料", "attachment", false],
    ["资质证书编号", "text", false],
    ["资质证书发证机关", "text", false],
    ["资质证书有效期至", "text", false],
    ["安全生产许可证编号", "text", false],
  ]);
});

test("段内槽同样保留万元单位并区分附件与文字属性", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "滨江工程业绩合同金额（万元）：（填写）"),
      block("paragraph", "滨江工程业绩合同金额：（填写）"),
      block("paragraph", "安全生产许可证复印件：（填写）"),
      block("paragraph", "滨江工程业绩证明材料：（由投标人填写）"),
      block("paragraph", "资质证书编号：（填写）"),
      block("paragraph", "资质证书发证机关：（填写）"),
      block("paragraph", "安全生产许可证有效期至：（填写）"),
    ],
    chapters,
  );
  expect(found.map((item) => [item.name, item.kind])).toEqual([
    ["滨江工程业绩合同金额（万元）", "text"],
    ["滨江工程业绩合同金额", "text"],
    ["安全生产许可证复印件", "attachment"],
    ["滨江工程业绩证明材料", "attachment"],
    ["资质证书编号", "text"],
    ["资质证书发证机关", "text"],
    ["安全生产许可证有效期至", "text"],
  ]);
});

test("表格列名保留万元单位，附件列与签章列分别识别", () => {
  const found = scanTemplateFields(
    [
      block("table", "资信表", [
        [
          "滨江工程业绩合同金额（万元）",
          "滨江工程业绩证明材料",
          "资质证书编号",
          "投标人（签章）",
        ],
        ["", "", "", ""],
      ]),
    ],
    chapters,
  );
  expect(
    found.map((item) => [item.name, item.kind, item.signature, item.fillBy]),
  ).toEqual([
    ["滨江工程业绩合同金额（万元）", "text", false, "ai"],
    ["滨江工程业绩证明材料", "attachment", false, "ai"],
    ["资质证书编号", "text", false, "ai"],
    ["投标人", "text", true, "manual"],
  ]);
  expect(found[0].context).toContain("滨江工程业绩合同金额（万元）");
  expect(found[3].context).toContain("投标人（签章）");
});

test("签章位即使带复印件字样也只标人工，不改成附件", () => {
  const found = scanTemplateFields(
    [
      block("paragraph", "投标人（签章）："),
      block("paragraph", "授权代表（签字）："),
      block("paragraph", "营业执照复印件（盖章）："),
    ],
    chapters,
  );
  expect(
    found.map((item) => [item.name, item.kind, item.signature, item.fillBy]),
  ).toEqual([
    ["投标人", "text", true, "manual"],
    ["授权代表", "text", true, "manual"],
    ["营业执照复印件", "text", true, "manual"],
  ]);
});

test("单项报价同格大小写分别扫描，保留已填金额并排除多行和万元表头", () => {
  const pair = "（大写金额）：　\n（小写金额）： ";
  const scan = (header: string, ...values: string[]) =>
    scanTemplateFields(
      [block("table", "", [[header], ...values.map((value) => [value])])],
      chapters,
    ).map((f) => f.name);
  expect(scan("投标总价", pair)).toEqual([
    "投标总价（大写）",
    "投标总价（小写）",
  ]);
  expect(scan("投标总价", pair + "100")).toEqual([]);
  expect(scan("投标总价（万元）", pair)).toEqual([]);
  expect(scan("投标总价", pair, pair)).toEqual([]);
});
