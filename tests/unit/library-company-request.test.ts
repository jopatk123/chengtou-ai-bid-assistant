import { expect, test } from "vitest";
import { normalizeLibraryProfileRequest } from "../../apps/desktop/src/main/modules/library/company-profile-request";

const base = {
  name: "福建省二建建设集团有限公司",
  legalRepresentative: "陈建国",
  address: "福建省福州市鼓楼区五四路 158 号",
  contactPerson: "林晓峰",
};

test("非对象请求按格式错误拒绝", () => {
  for (const request of [null, undefined, "企业", 1, [], true]) {
    expect(normalizeLibraryProfileRequest(request)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("企业名称必填，空白不算填写", () => {
  for (const name of ["", "   ", undefined, null, 1]) {
    expect(normalizeLibraryProfileRequest({ ...base, name })).toEqual({
      status: "invalid",
      reason: "name_required",
    });
  }
});

test("普通字段去除首尾空白，空串按未填写处理", () => {
  const result = normalizeLibraryProfileRequest({
    name: "  福建省二建建设集团有限公司  ",
    legalRepresentative: "  陈建国 ",
    address: "   ",
    contactPerson: "",
  });
  expect(result).toEqual({
    status: "ready",
    profile: {
      name: "福建省二建建设集团有限公司",
      legalRepresentative: "陈建国",
      address: null,
      contactPerson: null,
      creditCode: undefined,
      phone: undefined,
      email: undefined,
      bank: undefined,
      bankAccount: undefined,
    },
  });
});

test("敏感字段三态：省略保留、null 清除、非空字符串替换", () => {
  const result = normalizeLibraryProfileRequest({
    ...base,
    creditCode: "91350100MA2XXXXX0129",
    phone: null,
    email: "  bid@fj2j.cn ",
  });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.profile.creditCode).toBe("91350100MA2XXXXX0129");
  expect(result.profile.phone).toBeNull();
  expect(result.profile.email).toBe("bid@fj2j.cn");
  expect(result.profile.bank).toBeUndefined();
});

test("敏感字段为空串时不合法，避免把未改动误当成清除", () => {
  for (const field of ["creditCode", "phone", "email", "bank", "bankAccount"]) {
    expect(normalizeLibraryProfileRequest({ ...base, [field]: "  " })).toEqual({
      status: "invalid",
      reason: "empty_sensitive",
    });
  }
});

test("非字符串字段与超长字段分别给出原因", () => {
  expect(normalizeLibraryProfileRequest({ ...base, address: 158 })).toEqual({
    status: "invalid",
    reason: "malformed",
  });
  expect(
    normalizeLibraryProfileRequest({ ...base, bank: { name: "建行" } }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeLibraryProfileRequest({ ...base, address: "址".repeat(501) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
  expect(
    normalizeLibraryProfileRequest({
      ...base,
      name: "名".repeat(201),
    }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
});
