import { expect, test } from "vitest";
import { normalizeSaveEmployeeRequest } from "../../apps/desktop/src/main/modules/library/employee-request";

const base = {
  name: "张伟",
  role: "项目负责人",
  title: "电气工程高级工程师",
  education: "本科",
  major: "电气工程及其自动化",
  yearsExperience: 14,
  certificates: ["一级建造师（机电）"],
  photoAssetId: null,
  bio: null,
};

test("非对象请求按格式错误拒绝", () => {
  for (const request of [null, undefined, "员工", 1, [], true]) {
    expect(normalizeSaveEmployeeRequest(request)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("新增请求省略 ID，普通字段去空白，空串按未填写处理", () => {
  const result = normalizeSaveEmployeeRequest({
    ...base,
    name: "  张伟 ",
    role: "   ",
    bio: "",
  });
  expect(result).toEqual({
    status: "ready",
    employee: {
      id: null,
      name: "张伟",
      role: null,
      title: "电气工程高级工程师",
      education: "本科",
      major: "电气工程及其自动化",
      yearsExperience: 14,
      idCardNo: undefined,
      phone: undefined,
      email: undefined,
      certificates: ["一级建造师（机电）"],
      photoAssetId: null,
      bio: null,
    },
  });
});

test("填写 ID 表示覆盖该条目，ID 非字符串时按格式错误拒绝", () => {
  const result = normalizeSaveEmployeeRequest({ ...base, id: " em-1 " });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.employee.id).toBe("em-1");
  for (const id of ["", "   ", 1, {}]) {
    expect(normalizeSaveEmployeeRequest({ ...base, id })).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("姓名必填，空白不算填写", () => {
  for (const name of ["", "   ", undefined, null, 1]) {
    expect(normalizeSaveEmployeeRequest({ ...base, name })).toEqual({
      status: "invalid",
      reason: "name_required",
    });
  }
});

test("工作年限只接受非负有限数或未填写", () => {
  expect(
    normalizeSaveEmployeeRequest({ ...base, yearsExperience: null }),
  ).toMatchObject({ status: "ready", employee: { yearsExperience: null } });
  expect(
    normalizeSaveEmployeeRequest({ ...base, yearsExperience: -1 }),
  ).toEqual({ status: "invalid", reason: "number_invalid" });
  expect(
    normalizeSaveEmployeeRequest({ ...base, yearsExperience: "14" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
});

test("敏感字段三态：省略保留、null 清除、非空字符串替换", () => {
  const result = normalizeSaveEmployeeRequest({
    ...base,
    idCardNo: " 350102199001012046 ",
    phone: null,
  });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.employee.idCardNo).toBe("350102199001012046");
  expect(result.employee.phone).toBeNull();
  expect(result.employee.email).toBeUndefined();
});

test("敏感字段为空串时不合法，避免把未改动误当成清除", () => {
  for (const field of ["idCardNo", "phone", "email"]) {
    expect(normalizeSaveEmployeeRequest({ ...base, [field]: "  " })).toEqual({
      status: "invalid",
      reason: "empty_sensitive",
    });
  }
});

test("证书列表去空白、去空项、去重", () => {
  const result = normalizeSaveEmployeeRequest({
    ...base,
    certificates: [" 一级建造师（机电） ", "", "一级建造师（机电）", "安全员"],
  });
  expect(result).toMatchObject({
    status: "ready",
    employee: { certificates: ["一级建造师（机电）", "安全员"] },
  });
  expect(
    normalizeSaveEmployeeRequest({ ...base, certificates: "证书" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeSaveEmployeeRequest({
      ...base,
      certificates: Array.from({ length: 51 }, () => "证书"),
    }),
  ).toEqual({ status: "invalid", reason: "list_invalid" });
});

test("照片 ID 只接受非空字符串或 null", () => {
  expect(
    normalizeSaveEmployeeRequest({ ...base, photoAssetId: " asset-1 " }),
  ).toMatchObject({ status: "ready", employee: { photoAssetId: "asset-1" } });
  for (const photoAssetId of ["", "   ", undefined, 1, {}]) {
    expect(normalizeSaveEmployeeRequest({ ...base, photoAssetId })).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});
