import { expect, test } from "vitest";
import { normalizeSavePerformanceRequest } from "../../apps/desktop/src/main/modules/library/performance-request";

const base = {
  projectName: "仓山区城市道路照明设施运维服务",
  clientName: "福州市仓山区城市管理局",
  amountWan: 986,
  completedAt: "2025-03",
  role: "总承包",
  proofAssetIds: ["asset-1"],
  description: null,
};

test("非对象请求按格式错误拒绝", () => {
  for (const request of [null, undefined, "业绩", 1, [], true]) {
    expect(normalizeSavePerformanceRequest(request)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("新增请求省略 ID，字段去除首尾空白，空串按未填写处理", () => {
  const result = normalizeSavePerformanceRequest({
    ...base,
    projectName: "  仓山区城市道路照明设施运维服务 ",
    clientName: "   ",
    description: "",
  });
  expect(result).toEqual({
    status: "ready",
    performance: {
      id: null,
      projectName: "仓山区城市道路照明设施运维服务",
      clientName: null,
      amountWan: 986,
      completedAt: "2025-03",
      role: "总承包",
      proofAssetIds: ["asset-1"],
      description: null,
    },
  });
});

test("填写 ID 表示覆盖该条目，ID 非字符串时按格式错误拒绝", () => {
  const result = normalizeSavePerformanceRequest({ ...base, id: " pf-1 " });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.performance.id).toBe("pf-1");
  for (const id of ["", "   ", 1, {}]) {
    expect(normalizeSavePerformanceRequest({ ...base, id })).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("项目名称必填，空白不算填写", () => {
  for (const projectName of ["", "   ", undefined, null, 1]) {
    expect(normalizeSavePerformanceRequest({ ...base, projectName })).toEqual({
      status: "invalid",
      reason: "name_required",
    });
  }
});

test("合同金额只接受非负有限数或未填写", () => {
  expect(
    normalizeSavePerformanceRequest({ ...base, amountWan: null }),
  ).toMatchObject({ status: "ready", performance: { amountWan: null } });
  expect(
    normalizeSavePerformanceRequest({ ...base, amountWan: 0 }),
  ).toMatchObject({ status: "ready", performance: { amountWan: 0 } });
  expect(normalizeSavePerformanceRequest({ ...base, amountWan: -1 })).toEqual({
    status: "invalid",
    reason: "number_invalid",
  });
  expect(
    normalizeSavePerformanceRequest({ ...base, amountWan: Number.NaN }),
  ).toEqual({ status: "invalid", reason: "number_invalid" });
  expect(
    normalizeSavePerformanceRequest({ ...base, amountWan: "986" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
});

test("完成时间只接受年-月或未填写", () => {
  expect(
    normalizeSavePerformanceRequest({ ...base, completedAt: null }),
  ).toMatchObject({ status: "ready", performance: { completedAt: null } });
  for (const completedAt of ["2025-3", "2025-03-01", "2025-13", "2025"]) {
    expect(normalizeSavePerformanceRequest({ ...base, completedAt })).toEqual({
      status: "invalid",
      reason: "date_invalid",
    });
  }
  expect(
    normalizeSavePerformanceRequest({ ...base, completedAt: 202503 }),
  ).toEqual({ status: "invalid", reason: "malformed" });
});

test("证明图片 ID 列表去重且有上限", () => {
  expect(
    normalizeSavePerformanceRequest({
      ...base,
      proofAssetIds: [" asset-1 ", "asset-1", "asset-2"],
    }),
  ).toMatchObject({
    status: "ready",
    performance: { proofAssetIds: ["asset-1", "asset-2"] },
  });
  expect(
    normalizeSavePerformanceRequest({ ...base, proofAssetIds: "asset-1" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeSavePerformanceRequest({
      ...base,
      proofAssetIds: Array.from({ length: 51 }, (_, index) => `asset-${index}`),
    }),
  ).toEqual({ status: "invalid", reason: "list_invalid" });
});

test("非字符串字段与超长字段分别给出原因", () => {
  expect(normalizeSavePerformanceRequest({ ...base, role: 158 })).toEqual({
    status: "invalid",
    reason: "malformed",
  });
  expect(
    normalizeSavePerformanceRequest({ ...base, description: "说".repeat(501) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
  expect(
    normalizeSavePerformanceRequest({ ...base, projectName: "名".repeat(201) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
});
