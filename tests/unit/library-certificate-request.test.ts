import { expect, test } from "vitest";
import { normalizeSaveCertificateRequest } from "../../apps/desktop/src/main/modules/library/certificate-request";

const base = {
  name: "城市及道路照明工程专业承包一级",
  number: "D235001",
  issuer: "福建省住房和城乡建设厅",
  validFrom: "2023-07-01",
  validUntil: "2028-06-30",
  category: "施工资质",
  imageAssetIds: ["asset-1"],
  notes: null,
};

test("非对象请求按格式错误拒绝", () => {
  for (const request of [null, undefined, "证书", 1, [], true]) {
    expect(normalizeSaveCertificateRequest(request)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("新增请求省略 ID，字段去除首尾空白，空串按未填写处理", () => {
  const result = normalizeSaveCertificateRequest({
    ...base,
    name: "  城市及道路照明工程专业承包一级  ",
    issuer: "   ",
    notes: "",
  });
  expect(result).toEqual({
    status: "ready",
    certificate: {
      id: null,
      name: "城市及道路照明工程专业承包一级",
      number: "D235001",
      issuer: null,
      validFrom: "2023-07-01",
      validUntil: "2028-06-30",
      category: "施工资质",
      imageAssetIds: ["asset-1"],
      notes: null,
    },
  });
});

test("填写 ID 表示覆盖该条目，ID 非字符串时按格式错误拒绝", () => {
  const result = normalizeSaveCertificateRequest({ ...base, id: " ce-1 " });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.certificate.id).toBe("ce-1");
  for (const id of ["", "   ", 1, {}]) {
    expect(normalizeSaveCertificateRequest({ ...base, id })).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("证书名称必填，空白不算填写", () => {
  for (const name of ["", "   ", undefined, null, 1]) {
    expect(normalizeSaveCertificateRequest({ ...base, name })).toEqual({
      status: "invalid",
      reason: "name_required",
    });
  }
});

test("有效期必须是真实日期，且起始日期不晚于截止日期", () => {
  expect(
    normalizeSaveCertificateRequest({ ...base, validUntil: "2028-02-30" }),
  ).toEqual({ status: "invalid", reason: "date_invalid" });
  expect(
    normalizeSaveCertificateRequest({ ...base, validFrom: "2028-07-01" }),
  ).toEqual({ status: "invalid", reason: "date_invalid" });
  expect(
    normalizeSaveCertificateRequest({
      ...base,
      validFrom: "",
      validUntil: null,
    }),
  ).toMatchObject({ status: "ready" });
});

test("图片 ID 列表必须是字符串数组", () => {
  expect(
    normalizeSaveCertificateRequest({ ...base, imageAssetIds: "asset-1" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeSaveCertificateRequest({
      ...base,
      imageAssetIds: Array.from({ length: 51 }, (_, index) => `asset-${index}`),
    }),
  ).toEqual({ status: "invalid", reason: "list_invalid" });
  expect(
    normalizeSaveCertificateRequest({ ...base, imageAssetIds: [] }),
  ).toMatchObject({ status: "ready" });
});

test("非字符串字段与超长字段分别给出原因", () => {
  expect(normalizeSaveCertificateRequest({ ...base, issuer: 158 })).toEqual({
    status: "invalid",
    reason: "malformed",
  });
  expect(
    normalizeSaveCertificateRequest({ ...base, notes: "注".repeat(501) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
  expect(
    normalizeSaveCertificateRequest({ ...base, name: "名".repeat(201) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
});
