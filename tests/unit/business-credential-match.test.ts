import { expect, test } from "vitest";
import type {
  LibraryCertificate,
  LibraryPerformance,
} from "@chengtou/contracts";
import { matchCredential } from "../../apps/desktop/src/main/modules/business/credential-match";

import {
  resolveCredentialField,
  credentialLocksField,
} from "../../apps/desktop/src/main/modules/business/credential-resolver";

const today = "2026-06-01";

function certificate(
  overrides: Partial<LibraryCertificate> = {},
): LibraryCertificate {
  return {
    id: "ce-1",
    name: "安全生产许可证",
    number: "（闽）JZ 安许证字［2023］****",
    issuer: "福建省住房和城乡建设厅",
    validFrom: "2023-12-01",
    validUntil: "2026-11-30",
    category: "施工许可",
    imageAssetIds: ["im-1"],
    notes: null,
    updatedAt: "2026-11-02T09:30:00+08:00",
    ...overrides,
  };
}

function performance(
  overrides: Partial<LibraryPerformance> = {},
): LibraryPerformance {
  return {
    id: "pf-1",
    projectName: "滨江工程",
    clientName: "杭州市滨江区城市管理局",
    amountWan: 986,
    completedAt: "2025-03",
    role: "总承包",
    proofAssetIds: ["im-4", "im-5"],
    description: null,
    updatedAt: "2026-11-02T09:30:00+08:00",
    ...overrides,
  };
}

function match(
  fieldName: string,
  options: {
    certificates?: readonly LibraryCertificate[];
    performances?: readonly LibraryPerformance[];
    today?: string;
  } = {},
) {
  return matchCredential(
    fieldName,
    options.certificates ?? [certificate()],
    options.performances ?? [performance()],
    options.today ?? today,
  );
}

test("证书全名直接取编号，并带上关联图片", () => {
  expect(match("安全生产许可证")).toEqual({
    kind: "matched",
    value: "（闽）JZ 安许证字［2023］****",
    imageIds: ["im-1"],
  });
});

test("证书名称加编号、发证机关、有效期至精确组合", () => {
  expect(match("安全生产许可证编号")).toMatchObject({
    kind: "matched",
    value: "（闽）JZ 安许证字［2023］****",
  });
  expect(match("安全生产许可证发证机关")).toMatchObject({
    kind: "matched",
    value: "福建省住房和城乡建设厅",
  });
  expect(match("安全生产许可证有效期至")).toMatchObject({
    kind: "matched",
    value: "2026-11-30",
  });
});

test("证书常见标点与编号别名仍精确命中，不会把后缀剥掉", () => {
  expect(match("安全生产许可证：编号")).toMatchObject({ kind: "matched" });
  expect(match("安全生产许可证（证书编号）")).toMatchObject({
    kind: "matched",
    value: "（闽）JZ 安许证字［2023］****",
  });
  expect(match("安全生产许可证【发证机关】")).toMatchObject({
    kind: "matched",
    value: "福建省住房和城乡建设厅",
  });
  expect(match("安全生产许可证 · 有效期止")).toMatchObject({
    kind: "matched",
    value: "2026-11-30",
  });
  expect(match("安全生产许可证-证号")).toMatchObject({ kind: "matched" });
});

test("证书复印件值为空，只返回关联图片", () => {
  expect(match("安全生产许可证复印件")).toEqual({
    kind: "matched",
    value: null,
    imageIds: ["im-1"],
  });
  expect(match("安全生产许可证（扫描件）")).toEqual({
    kind: "matched",
    value: null,
    imageIds: ["im-1"],
  });
});

test("证书名带虚构证照标注仍按真名匹配复印件", () => {
  const snapshot = {
    profile: null,
    certificates: [certificate({ name: "安全生产许可证（虚构证照）" })],
    performances: [],
    assets: [{ id: "im-1", name: "x.png" }],
    existingAssetIds: new Set(["im-1"]),
  };
  expect(
    resolveCredentialField("安全生产许可证", "attachment", snapshot, today),
  ).toEqual({
    kind: "fill",
    value: "【已附 1 张图片】",
    imageIds: ["im-1"],
  });
  expect(
    match("安全生产许可证复印件", {
      certificates: [certificate({ name: "安全生产许可证（虚构证照）" })],
    }),
  ).toEqual({
    kind: "matched",
    value: null,
    imageIds: ["im-1"],
  });
  expect(
    match("建筑工程施工总承包壹级复印件", {
      certificates: [
        certificate({
          id: "ce-qual",
          name: "建筑工程施工总承包壹级（虚构资质）",
          imageAssetIds: ["im-qual"],
        }),
      ],
    }),
  ).toEqual({
    kind: "matched",
    value: null,
    imageIds: ["im-qual"],
  });
});

test("证书过期或尚未生效时明确拦截，不填错值", () => {
  expect(match("安全生产许可证编号", { today: "2026-12-01" })).toEqual({
    kind: "blocked",
    reason: "证书已过期，不能用于回填",
  });
  expect(
    match("安全生产许可证编号", {
      certificates: [certificate({ validFrom: "2026-07-01" })],
    }),
  ).toEqual({
    kind: "blocked",
    reason: "证书尚未生效，不能用于回填",
  });
});

test("有效期当日仍可用，缺起始或截止日期时不误判过期", () => {
  expect(match("安全生产许可证编号", { today: "2026-11-30" })).toMatchObject({
    kind: "matched",
  });
  expect(match("安全生产许可证编号", { today: "2023-12-01" })).toMatchObject({
    kind: "matched",
  });
  expect(
    match("安全生产许可证编号", {
      certificates: [certificate({ validFrom: null, validUntil: null })],
    }),
  ).toMatchObject({ kind: "matched" });
});

test("同名证书、缺值或未关联复印件时拦截，不猜测", () => {
  expect(
    match("安全生产许可证编号", {
      certificates: [
        certificate(),
        certificate({ id: "ce-2", number: "另一编号" }),
      ],
    }),
  ).toEqual({
    kind: "blocked",
    reason: "资信库存在同名证书，无法确定填写哪一份",
  });
  expect(
    match("安全生产许可证编号", {
      certificates: [certificate({ number: null })],
    }),
  ).toEqual({ kind: "blocked", reason: "证书未填写编号" });
  expect(
    match("安全生产许可证发证机关", {
      certificates: [certificate({ issuer: "  " })],
    }),
  ).toEqual({ kind: "blocked", reason: "证书未填写发证机关" });
  expect(
    match("安全生产许可证有效期至", {
      certificates: [certificate({ validUntil: null })],
    }),
  ).toEqual({ kind: "blocked", reason: "证书未填写有效期" });
  expect(
    match("安全生产许可证复印件", {
      certificates: [certificate({ imageAssetIds: [] })],
    }),
  ).toEqual({ kind: "blocked", reason: "证书未关联复印件图片" });
});

test("标点不同但归一后同名的证书视为歧义", () => {
  expect(
    match("ISO9001编号", {
      certificates: [
        certificate({
          id: "ce-iso-1",
          name: "ISO-9001",
          number: "A",
        }),
        certificate({
          id: "ce-iso-2",
          name: "ISO 9001",
          number: "B",
        }),
      ],
    }),
  ).toEqual({
    kind: "blocked",
    reason: "资信库存在同名证书，无法确定填写哪一份",
  });
});

test("证书不能靠含糊子串命中，短名不抢长名", () => {
  const certificates = [
    certificate({ id: "ce-short", name: "安全", number: "短编号" }),
    certificate(),
  ];
  expect(match("安全", { certificates })).toEqual({
    kind: "matched",
    value: "短编号",
    imageIds: ["im-1"],
  });
  expect(match("安全生产许可证编号", { certificates })).toMatchObject({
    kind: "matched",
    value: "（闽）JZ 安许证字［2023］****",
  });
  expect(match("生产许可证编号", { certificates })).toBeNull();
  expect(match("许可证", { certificates })).toBeNull();
  expect(match("安全生产许可证等级", { certificates })).toBeNull();
  expect(match("ISO 9001编号", { certificates: [certificate()] })).toBeNull();
});

test("业绩必须带业绩语境，按项目名称加后缀精确组合", () => {
  expect(match("滨江工程业绩项目名称")).toEqual({
    kind: "matched",
    value: "滨江工程",
    imageIds: ["im-4", "im-5"],
  });
  expect(match("滨江工程业绩委托单位")).toMatchObject({
    kind: "matched",
    value: "杭州市滨江区城市管理局",
  });
  expect(match("滨江工程业绩完工年月")).toMatchObject({
    kind: "matched",
    value: "2025-03",
  });
  expect(match("滨江工程业绩合同金额（万元）")).toMatchObject({
    kind: "matched",
    value: "986",
  });
});

test("业绩名称与后缀之间的常见标点可忽略", () => {
  expect(match("滨江工程 业绩 项目名称")).toMatchObject({
    kind: "matched",
    value: "滨江工程",
  });
  expect(match("滨江工程业绩：委托单位")).toMatchObject({ kind: "matched" });
  expect(match("滨江工程业绩合同金额(万元)")).toMatchObject({
    kind: "matched",
    value: "986",
  });
  expect(match("滨江工程业绩【完工年月】")).toMatchObject({
    kind: "matched",
    value: "2025-03",
  });
});

test("业绩证明材料值为空，只返回关联图片", () => {
  expect(match("滨江工程业绩证明材料")).toEqual({
    kind: "matched",
    value: null,
    imageIds: ["im-4", "im-5"],
  });
  expect(match("滨江工程业绩复印件")).toEqual({
    kind: "matched",
    value: null,
    imageIds: ["im-4", "im-5"],
  });
});

test("没有业绩语境或名称不是精确全名时不抢业绩", () => {
  expect(match("滨江工程项目名称")).toBeNull();
  expect(match("滨江工程委托单位")).toBeNull();
  expect(match("滨江工程合同金额（万元）")).toBeNull();
  expect(match("滨江业绩项目名称")).toBeNull();
  expect(match("工程业绩项目名称")).toBeNull();
  expect(match("滨江工程业绩")).toBeNull();
});

test("通用字段项目名称、投标报价等不占用资信匹配", () => {
  expect(match("项目名称")).toBeNull();
  expect(match("投标报价")).toBeNull();
  expect(match("委托单位")).toBeNull();
  expect(match("合同金额（万元）")).toBeNull();
  expect(match("完工年月")).toBeNull();
  expect(match("业绩项目名称")).toBeNull();
  expect(match("类似业绩")).toBeNull();
  expect(match("公司名称")).toBeNull();
});

test("业绩合同金额单位不明时拦截，不换算、不错配", () => {
  expect(match("滨江工程业绩合同金额")).toEqual({
    kind: "blocked",
    reason: "合同金额单位不是万元，不能从资信库直接填写",
  });
  expect(match("滨江工程业绩合同金额（元）")).toEqual({
    kind: "blocked",
    reason: "合同金额单位不是万元，不能从资信库直接填写",
  });
  expect(match("滨江工程业绩合同金额（亿元）")).toEqual({
    kind: "blocked",
    reason: "合同金额单位不是万元，不能从资信库直接填写",
  });
});

test("同名业绩、缺值或未关联证明时拦截", () => {
  expect(
    match("滨江工程业绩项目名称", {
      performances: [
        performance(),
        performance({ id: "pf-2", clientName: "另一家单位" }),
      ],
    }),
  ).toEqual({
    kind: "blocked",
    reason: "资信库存在同名业绩，无法确定填写哪一份",
  });
  expect(
    match("滨江工程业绩委托单位", {
      performances: [performance({ clientName: null })],
    }),
  ).toEqual({ kind: "blocked", reason: "业绩未填写委托单位" });
  expect(
    match("滨江工程业绩完工年月", {
      performances: [performance({ completedAt: "" })],
    }),
  ).toEqual({ kind: "blocked", reason: "业绩未填写完工年月" });
  expect(
    match("滨江工程业绩合同金额（万元）", {
      performances: [performance({ amountWan: null })],
    }),
  ).toEqual({ kind: "blocked", reason: "业绩未填写合同金额" });
  expect(
    match("滨江工程业绩证明材料", {
      performances: [performance({ proofAssetIds: [] })],
    }),
  ).toEqual({ kind: "blocked", reason: "业绩未关联证明材料" });
});

test("业绩项目名称含「业绩」时按最后一次切分，避免截断", () => {
  const row = performance({
    projectName: "仓山业绩改造工程",
    amountWan: 318,
  });
  expect(
    match("仓山业绩改造工程业绩项目名称", { performances: [row] }),
  ).toMatchObject({
    kind: "matched",
    value: "仓山业绩改造工程",
  });
});

test("长证书名带括号时仍按全名匹配，空白字段无关", () => {
  const row = certificate({
    name: "质量管理体系认证（ISO 9001）",
    number: "00125Q3****R2L",
    imageAssetIds: ["im-2"],
  });
  expect(
    match("质量管理体系认证（ISO 9001）编号", { certificates: [row] }),
  ).toEqual({
    kind: "matched",
    value: "00125Q3****R2L",
    imageIds: ["im-2"],
  });
  expect(match("质量管理体系认证编号", { certificates: [row] })).toBeNull();
  expect(match("  ")).toBeNull();
  expect(match("")).toBeNull();
});

test("合同金额为 0 仍可填写；文字字段也返回关联图片", () => {
  expect(
    match("滨江工程业绩合同金额（万元）", {
      performances: [performance({ amountWan: 0 })],
    }),
  ).toEqual({
    kind: "matched",
    value: "0",
    imageIds: ["im-4", "im-5"],
  });
  expect(match("安全生产许可证发证机关")?.kind).toBe("matched");
  expect(match("安全生产许可证发证机关")).toMatchObject({
    imageIds: ["im-1"],
  });
});

test("旧模板的文字字段不伪装成已附图，关联缺图不部分回填，缺资料不交给模型", () => {
  const snapshot = {
    profile: null,
    certificates: [certificate()],
    performances: [performance()],
    assets: [],
    existingAssetIds: new Set(["im-1", "im-4"]),
  };
  expect(
    resolveCredentialField("安全生产许可证复印件", "text", snapshot, today),
  ).toMatchObject({
    kind: "unresolved",
    reason: expect.stringContaining("附件"),
  });
  expect(
    resolveCredentialField(
      "滨江工程业绩证明材料",
      "attachment",
      snapshot,
      today,
    ),
  ).toMatchObject({
    kind: "unresolved",
    reason: expect.stringContaining("不存在"),
  });
  expect(
    resolveCredentialField("安全生产许可证编号", "text", snapshot, today),
  ).toMatchObject({ kind: "fill", imageIds: [] });
  expect(
    credentialLocksField("其他工程业绩合同金额（万元）", snapshot, today),
  ).toBe(true);
  expect(credentialLocksField("证书编号", snapshot, today)).toBe(true);
  expect(credentialLocksField("项目名称", snapshot, today)).toBe(false);
});
