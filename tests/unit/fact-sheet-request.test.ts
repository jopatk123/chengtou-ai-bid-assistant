import { expect, test } from "vitest";
import { normalizeFactSheetRequest } from "../../apps/desktop/src/main/modules/facts/fact-sheet-request";

const group = { id: "g-company", title: " 公司信息 " };
const item = {
  id: "f-name",
  groupId: "g-company",
  label: " 投标人名称 ",
  value: " 福建省二建建设集团有限公司 ",
  valueStrategy: "inherit" as const,
  sourceKind: "credential" as const,
  sourceRef: { note: " 资信库 · 企业基本信息 " },
};

test("按数组顺序定顺序，文本去首尾空白，空值归为缺值", () => {
  const normalized = normalizeFactSheetRequest({
    expectedVersion: 0,
    defaultStrategy: "omit",
    groups: [group, { id: "g-people", title: "人员配置" }],
    items: [
      item,
      {
        ...item,
        id: "f-site",
        label: "本地服务网点",
        value: "   ",
        sourceRef: {
          block: {
            fileId: "file-1",
            generation: 1,
            ordinal: 12,
            row: 3,
            label: "商务条款表",
          },
        },
      },
    ],
  });

  expect(normalized.defaultStrategy).toBe("omit");
  expect(normalized.groups).toEqual([
    { id: "g-company", title: "公司信息", sortOrder: 0 },
    { id: "g-people", title: "人员配置", sortOrder: 1 },
  ]);
  expect(normalized.items[0]).toEqual({
    id: "f-name",
    groupId: "g-company",
    label: "投标人名称",
    value: "福建省二建建设集团有限公司",
    valueStrategy: "inherit",
    sourceKind: "credential",
    sourceRef: { note: "资信库 · 企业基本信息" },
    sortOrder: 0,
  });
  expect(normalized.items[1].value).toBeNull();
  expect(normalized.items[1].sortOrder).toBe(1);
  expect(normalized.items[1].sourceRef.block).toEqual({
    fileId: "file-1",
    generation: 1,
    ordinal: 12,
    row: 3,
    label: "商务条款表",
  });
});

test("未给缺值方式时沿用当前默认", () => {
  const normalized = normalizeFactSheetRequest({
    expectedVersion: 2,
    groups: [],
    items: [],
  });
  expect(normalized.defaultStrategy).toBeNull();
});

test("每条事实须标明来源", () => {
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, sourceRef: {} }],
    }),
  ).toThrow("事实条目须标明来源。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, sourceRef: { note: "  " } }],
    }),
  ).toThrow("事实来源说明不能为空。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [
        {
          ...item,
          sourceRef: {
            block: {
              fileId: "file-1",
              generation: 1,
              ordinal: -1,
              label: "表",
            },
          },
        },
      ],
    }),
  ).toThrow("事实来源定位无效。");
});

test("分组与条目的标识、标题和取值不合规时拒绝保存", () => {
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [{ id: "g-1", title: "  " }],
      items: [],
    }),
  ).toThrow("事实分组标题不能为空。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [{ id: "分组", title: "公司信息" }],
      items: [],
    }),
  ).toThrow("事实分组标识无效。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group, { id: "g-company", title: "重复标识" }],
      items: [],
    }),
  ).toThrow("事实分组标识重复。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [item, { ...item, label: "另一个名称" }],
    }),
  ).toThrow("事实条目标识重复。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, groupId: "g-missing" }],
    }),
  ).toThrow("事实条目引用了不存在的分组。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, label: " " }],
    }),
  ).toThrow("事实条目名称不能为空。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, value: 12 as unknown as string }],
    }),
  ).toThrow("事实取值无效。");
});

test("缺值方式、来源类型和表版本不在允许范围内时拒绝保存", () => {
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: -1,
      groups: [],
      items: [],
    }),
  ).toThrow("事实表保存请求无效。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      defaultStrategy: "guess" as never,
      groups: [],
      items: [],
    }),
  ).toThrow("缺值方式无效。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, valueStrategy: "guess" as never }],
    }),
  ).toThrow("事实缺值方式无效。");
  expect(() =>
    normalizeFactSheetRequest({
      expectedVersion: 0,
      groups: [group],
      items: [{ ...item, sourceKind: "guess" as never }],
    }),
  ).toThrow("事实来源类型无效。");
});
