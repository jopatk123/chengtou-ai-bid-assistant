import { test, expect } from "vitest";
import {
  personnelProofs,
  expandPersonnelTable,
} from "../../apps/desktop/src/main/modules/business/personnel";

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
