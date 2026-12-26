import { test, expect } from "vitest";
import {
  personnelProofs,
  expandPersonnelTable,
  personnelRows,
  uniquePersonnel,
} from "../../apps/desktop/src/main/modules/business/personnel";
import type { FactItem, FactSheet } from "@chengtou/contracts";

test("人员图片按完整姓名和材料类型匹配，文件名近似不串人", () => {
  const assets = [
    "王明-证书-建造师.png",
    "王明-身份证人像面.jpg",
    "王明华-身份证国徽面.png",
    "王明-其他.png",
    "王明-劳动合同.pdf",
    "王明-社保信息.png",
  ].map((name, i) => ({ name, id: String(i) }));
  expect(personnelProofs("王明", assets).map((a) => a.id)).toEqual([
    "1",
    "5",
    "0",
  ]);
});

test("只扩展人员表末尾的空白省略号行，不复制书签或覆盖已填单元格", () => {
  const rows = [
    [
      "序号",
      "姓名",
      "性别",
      "专业",
      "工作经历（含年限）",
      "资质证书",
      "拟在本项目中分担的任务",
    ],
    ["…", "", "", "", "", "", ""],
  ];
  const xml =
    '<w:tbl><w:tr></w:tr><w:tr w14:paraId="ABC"><w:t>…</w:t></w:tr></w:tbl>';
  expect(expandPersonnelTable(xml, rows, 2)).toBe(
    "<w:tbl><w:tr></w:tr><w:tr><w:t>1</w:t></w:tr><w:tr><w:t>2</w:t></w:tr></w:tbl>",
  );
  expect(
    expandPersonnelTable(xml.replace("…", "…<w:bookmarkStart/>"), rows, 2),
  ).toBeUndefined();
  rows[1][1] = "王明";
  expect(expandPersonnelTable(xml, rows, 2)).toBeUndefined();
});

test("施工项目管理机构表按职务职称列扩展省略号行", () => {
  const rows = [
    ["序号", "姓名", "职务", "职称", "专业", "执业资格", "承担工作"],
    ["…", "", "", "", "", "", ""],
  ];
  const xml =
    '<w:tbl><w:tr></w:tr><w:tr w14:paraId="ABC"><w:t>…</w:t></w:tr></w:tbl>';
  expect(expandPersonnelTable(xml, rows, 2)).toBe(
    "<w:tbl><w:tr></w:tr><w:tr><w:t>1</w:t></w:tr><w:tr><w:t>2</w:t></w:tr></w:tbl>",
  );
});

test("施工人员事实按职务·姓名写入，同名只留一条", () => {
  const item = (id: string, label: string, value: string): FactItem => ({
    id,
    groupId: "team",
    label,
    value,
    valueStrategy: "inherit",
    sourceKind: "user",
    sourceRef: { note: "测试" },
    status: "confirmed",
    sortOrder: 0,
    version: 1,
    verifiedVersion: null,
    verifiedAt: null,
    updatedAt: "t",
  });
  const sheet: FactSheet = {
    version: 1,
    defaultStrategy: "omit",
    groups: [
      {
        id: "team",
        title: "项目服务团队",
        sortOrder: 0,
        version: 1,
        updatedAt: "t",
      },
    ],
    items: [
      item("manager", "项目经理姓名", "黄建国"),
      item(
        "staff",
        "项目经理 · 黄建国",
        "黄建国，男，土木工程，16年，一级建造师（建筑工程）、B证",
      ),
    ],
    confirmedVersion: 1,
    confirmedAt: "t",
    needsReview: false,
  };
  for (const [value, years, cert] of [
    ["黄建国，土木工程，16年", "16年", ""],
    ["黄建国，土木工程，16年，一建", "16年", "一建"],
    ["黄建国，土木工程，一建", "", "一建"],
  ]) {
    const [person] = personnelRows({
      ...sheet,
      items: [item("staff", "项目经理 · 黄建国", value)],
    });
    expect(person.cells.slice(3, 5)).toEqual([years, cert]);
  }
  const rows = personnelRows(sheet);
  expect(rows.map((row) => row.cells[0])).toEqual(["黄建国", "黄建国"]);
  expect(rows[1].cells).toEqual([
    "黄建国",
    "男",
    "土木工程",
    "16年",
    "一级建造师（建筑工程）、B证",
    "项目经理",
  ]);
});

test("施工人员去掉虚构人物标注后同名只留一条，证书编号不随虚构标注丢掉", () => {
  const item = (id: string, label: string, value: string): FactItem => ({
    id,
    groupId: "org",
    label,
    value,
    valueStrategy: "inherit",
    sourceKind: "user",
    sourceRef: { note: "测试" },
    status: "confirmed",
    sortOrder: 0,
    version: 1,
    verifiedVersion: null,
    verifiedAt: null,
    updatedAt: "t",
  });
  const sheet: FactSheet = {
    version: 1,
    defaultStrategy: "omit",
    groups: [
      {
        id: "org",
        title: "项目管理机构",
        sortOrder: 0,
        version: 1,
        updatedAt: "t",
      },
    ],
    items: [
      item("name", "项目经理姓名", "黄建国"),
      item(
        "staff",
        "项目经理 · 黄建国（虚构人物）",
        "黄建国（虚构人物），男，土木工程，16年，一级建造师（建筑工程）（虚构证书，注册编号：闽13500000001）",
      ),
    ],
    confirmedVersion: 1,
    confirmedAt: "t",
    needsReview: false,
  };
  const people = uniquePersonnel(personnelRows(sheet));
  expect(people).toHaveLength(1);
  expect(people[0].cells[0]).toBe("黄建国");
  expect(people[0].cells[4]).toContain("一级建造师（建筑工程）");
  expect(people[0].cells[4]).not.toContain("虚构");
});

test("施工项目管理机构同名不同岗都保留", () => {
  const item = (id: string, label: string, value: string): FactItem => ({
    id,
    groupId: "org",
    label,
    value,
    valueStrategy: "inherit",
    sourceKind: "user",
    sourceRef: { note: "测试" },
    status: "confirmed",
    sortOrder: 0,
    version: 1,
    verifiedVersion: null,
    verifiedAt: null,
    updatedAt: "t",
  });
  const sheet: FactSheet = {
    version: 1,
    defaultStrategy: "omit",
    groups: [
      {
        id: "org",
        title: "项目管理机构",
        sortOrder: 0,
        version: 1,
        updatedAt: "t",
      },
    ],
    items: [
      item("pm", "项目经理 · 黄建国", "黄建国，男，土木工程，16年，一建"),
      item("qc", "质检员 · 黄建国", "黄建国，男，土木工程，8年，质检员证"),
    ],
    confirmedVersion: 1,
    confirmedAt: "t",
    needsReview: false,
  };
  const people = uniquePersonnel(personnelRows(sheet));
  expect(people).toHaveLength(2);
  expect(new Set(people.map((person) => person.cells[1]))).toEqual(
    new Set(["项目经理", "质检员"]),
  );
});
