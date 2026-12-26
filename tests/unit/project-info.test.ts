import { expect, test } from "vitest";
import { blockFields } from "../../apps/desktop/src/main/modules/project/project-info";

test("明示字段支持正文、键值表和表头，保留不同取值", () => {
  const base = { ordinal: 0, text: "" };
  expect(
    blockFields({
      ...base,
      kind: "paragraph",
      text: "项目名称：主机巡检\n采购方式: 公开招标\n正文提到编号但没有标注。",
    }),
  ).toEqual([
    { label: "项目名称", value: "主机巡检" },
    { label: "采购方式", value: "公开招标" },
  ]);
  expect(
    blockFields({
      ...base,
      kind: "table",
      rows: [["项目编号", "LOT-A", "预算金额：", "12 万元"]],
    }),
  ).toEqual([
    { label: "项目编号", value: "LOT-A" },
    { label: "预算金额", value: "12 万元" },
  ]);
  expect(
    blockFields({
      ...base,
      kind: "table",
      rows: [
        ["项目名称", "预算金额"],
        ["管网维护", "8 万元"],
        ["管网维护", "9 万元"],
      ],
    }),
  ).toEqual([
    { label: "项目名称", value: "管网维护" },
    { label: "预算金额", value: "8 万元" },
    { label: "项目名称", value: "管网维护" },
    { label: "预算金额", value: "9 万元" },
  ]);
});

test("招标编号按项目编号抽出", () => {
  expect(
    blockFields({
      ordinal: 0,
      kind: "paragraph",
      text: "招标编号：晋建施招20260922030\n项目名称：五里高新园商办综合体",
    }),
  ).toEqual([
    { label: "项目编号", value: "晋建施招20260922030" },
    { label: "项目名称", value: "五里高新园商办综合体" },
  ]);
});

test("招标项目编号也按项目编号抽出", () => {
  expect(
    blockFields({
      ordinal: 0,
      kind: "paragraph",
      text: "招标项目编号：晋建施招20260922030\n项目名称：五里高新园商办综合体",
    }),
  ).toEqual([
    { label: "项目编号", value: "晋建施招20260922030" },
    { label: "项目名称", value: "五里高新园商办综合体" },
  ]);
});
