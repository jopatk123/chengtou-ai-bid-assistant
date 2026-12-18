import { expect, test } from "vitest";
import { localCalendarDay } from "@chengtou/contracts";
import {
  credentialKind,
  credentialOptions,
  isCertificateCurrent,
  todayYmd,
  type CertificateRecord,
  type PerformanceRecord,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/template/credential-options";

const today = "2026-12-18";

function certificate(
  patch: Partial<CertificateRecord> & Pick<CertificateRecord, "id" | "name">,
): CertificateRecord {
  return {
    number: "A-1",
    issuer: "住建部",
    validFrom: "2024-01-01",
    validUntil: "2028-12-31",
    ...patch,
  };
}

function performance(
  patch: Partial<PerformanceRecord> &
    Pick<PerformanceRecord, "id" | "projectName">,
): PerformanceRecord {
  return {
    clientName: "城投集团",
    amountWan: 986,
    completedAt: "2024-06",
    role: "总包",
    ...patch,
  };
}

test("仅白名单通用文字字段可配资信库，项目名称投标金额单位不明不配", () => {
  expect(credentialKind("证书编号")).toEqual({
    source: "certificate",
    field: "number",
  });
  expect(credentialKind(" 资质名称：")).toEqual({
    source: "certificate",
    field: "name",
  });
  expect(credentialKind("证书名称")).toEqual({
    source: "certificate",
    field: "name",
  });
  expect(credentialKind("业绩项目名称")).toEqual({
    source: "performance",
    field: "projectName",
  });
  expect(credentialKind("业绩委托单位")).toEqual({
    source: "performance",
    field: "clientName",
  });
  expect(credentialKind("业绩完工年月")).toEqual({
    source: "performance",
    field: "completedAt",
  });
  expect(credentialKind("业绩合同金额（万元）")).toEqual({
    source: "performance",
    field: "amountWan",
  });
  expect(credentialKind("项目名称")).toBeUndefined();
  expect(credentialKind("招标项目名称")).toBeUndefined();
  expect(credentialKind("投标金额")).toBeUndefined();
  expect(credentialKind("合同金额")).toBeUndefined();
  expect(credentialKind("单位")).toBeUndefined();
  expect(credentialKind("委托单位")).toBeUndefined();
  expect(credentialKind("附件")).toBeUndefined();
  expect(credentialKind("签章")).toBeUndefined();
});

test("改值选用与自动回填使用同一套本机日历日", () => {
  const now = new Date(2026, 11, 18, 23, 30, 0);
  expect(todayYmd(now)).toBe(localCalendarDay(now));
  expect(todayYmd(now)).toBe("2026-12-18");
});

test("证书当天仍有效，过期和尚未生效排除，长期和无起始可选用", () => {
  expect(
    isCertificateCurrent(
      { validFrom: "2026-12-18", validUntil: "2026-12-18" },
      today,
    ),
  ).toBe(true);
  expect(
    isCertificateCurrent({ validFrom: null, validUntil: "2026-12-17" }, today),
  ).toBe(false);
  expect(
    isCertificateCurrent(
      { validFrom: "2026-12-19", validUntil: "2028-01-01" },
      today,
    ),
  ).toBe(false);
  expect(
    isCertificateCurrent({ validFrom: null, validUntil: null }, today),
  ).toBe(true);
});

test("证书选项跳过无效条目和空值，同名用编号区分", () => {
  const options = credentialOptions(
    { source: "certificate", field: "name" },
    {
      certificates: [
        certificate({ id: "ok", name: "施工总承包一级" }),
        certificate({
          id: "same",
          name: "施工总承包一级",
          number: "B-2",
          issuer: "省厅",
        }),
        certificate({
          id: "expired",
          name: "已过期",
          validUntil: "2026-12-01",
        }),
        certificate({
          id: "future",
          name: "未生效",
          validFrom: "2027-01-01",
        }),
        certificate({ id: "blank", name: "   ", number: "C-3" }),
      ],
    },
    today,
  );
  expect(options.map((row) => row.value)).toEqual([
    "施工总承包一级",
    "施工总承包一级",
  ]);
  expect(options[0]?.caption).toContain("编号 A-1");
  expect(options[1]?.caption).toContain("编号 B-2");
  expect(options.every((row) => row.source === "资质证书")).toBe(true);
});

test("证书编号只给出有效证书的真实编号", () => {
  expect(
    credentialOptions(
      { source: "certificate", field: "number" },
      {
        certificates: [
          certificate({ id: "ok", name: "ISO9001", number: "CN-9" }),
          certificate({ id: "empty", name: "无编号", number: null }),
          certificate({
            id: "expired",
            name: "旧证",
            number: "OLD",
            validUntil: "2020-01-01",
          }),
        ],
      },
      today,
    ),
  ).toEqual([
    {
      id: "ok",
      value: "CN-9",
      source: "资质证书",
      caption: "ISO9001 · 住建部 · 自 2024-01-01 · 至 2028-12-31",
    },
  ]);
});

test("业绩选项带上来源与其余字段，金额 0 可选用，缺值跳过", () => {
  const options = credentialOptions(
    { source: "performance", field: "projectName" },
    {
      performances: [
        performance({ id: "p1", projectName: "道路改造" }),
        performance({
          id: "p2",
          projectName: "道路改造",
          clientName: "水务集团",
          amountWan: 0,
          completedAt: "2023-11",
          role: null,
        }),
        performance({ id: "blank", projectName: "  " }),
      ],
    },
  );
  expect(options).toHaveLength(2);
  expect(options[0]).toMatchObject({
    value: "道路改造",
    source: "业绩",
    caption: "城投集团 · 2024-06 · 986 万元 · 总包",
  });
  expect(options[1]?.caption).toContain("水务集团");
  expect(
    credentialOptions(
      { source: "performance", field: "completedAt" },
      { performances: [performance({ id: "p1", projectName: "道路改造" })] },
    )[0]?.value,
  ).toBe("2024-06");
  expect(
    credentialOptions(
      { source: "performance", field: "amountWan" },
      {
        performances: [
          performance({ id: "p2", projectName: "道路改造", amountWan: 0 }),
        ],
      },
    )[0]?.value,
  ).toBe("0");
  expect(
    credentialOptions(
      { source: "performance", field: "clientName" },
      {
        performances: [
          performance({ id: "none", projectName: "空委托", clientName: null }),
        ],
      },
    ),
  ).toEqual([]);
});

test("完全同名且其余字段也相同时用条目序号区分", () => {
  const options = credentialOptions(
    { source: "performance", field: "projectName" },
    {
      performances: [
        performance({ id: "a", projectName: "同名项目" }),
        performance({ id: "b", projectName: "同名项目" }),
      ],
    },
  );
  expect(options.map((row) => row.caption)).toEqual([
    "城投集团 · 2024-06 · 986 万元 · 总包 · 第 1 条",
    "城投集团 · 2024-06 · 986 万元 · 总包 · 第 2 条",
  ]);
});
