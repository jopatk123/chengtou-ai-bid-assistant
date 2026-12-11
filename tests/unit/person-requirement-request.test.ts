import { expect, test } from "vitest";
import { normalizeSavePersonRequirementRequest } from "../../apps/desktop/src/main/modules/facts/person-requirement-request";

const base = {
  role: "项目负责人",
  certificates: ["注册电气工程师"],
  titleKeyword: "高级工程师",
  minYears: 5,
  note: "招标第三章要求",
};

test("非对象请求按格式错误拒绝", () => {
  for (const request of [null, undefined, "人员", 1, [], true]) {
    expect(normalizeSavePersonRequirementRequest(request)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("新增请求省略 ID，字段去除首尾空白，空串按未填写处理", () => {
  expect(
    normalizeSavePersonRequirementRequest({
      ...base,
      role: "  项目负责人 ",
      titleKeyword: "   ",
      note: "",
    }),
  ).toEqual({
    status: "ready",
    requirement: {
      id: null,
      role: "项目负责人",
      certificates: ["注册电气工程师"],
      titleKeyword: null,
      minYears: 5,
      note: null,
    },
  });
});

test("填写 ID 表示覆盖该要求，ID 非字符串时按格式错误拒绝", () => {
  const result = normalizeSavePersonRequirementRequest({
    ...base,
    id: " pr-1 ",
  });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.requirement.id).toBe("pr-1");
  for (const id of ["", "   ", 1, {}]) {
    expect(normalizeSavePersonRequirementRequest({ ...base, id })).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("角色必填，且不超过角色名上限", () => {
  for (const role of ["", "   ", undefined, null, 1]) {
    expect(normalizeSavePersonRequirementRequest({ ...base, role })).toEqual({
      status: "invalid",
      reason: "name_required",
    });
  }
  expect(
    normalizeSavePersonRequirementRequest({ ...base, role: "岗".repeat(41) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
  expect(
    normalizeSavePersonRequirementRequest({ ...base, role: "岗".repeat(40) })
      .status,
  ).toBe("ready");
});

test("证书列表去重且有上限", () => {
  expect(
    normalizeSavePersonRequirementRequest({
      ...base,
      certificates: [" 注册电气工程师 ", "注册电气工程师", "一级建造师"],
    }),
  ).toMatchObject({
    status: "ready",
    requirement: { certificates: ["注册电气工程师", "一级建造师"] },
  });
  expect(
    normalizeSavePersonRequirementRequest({ ...base, certificates: "证书" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeSavePersonRequirementRequest({
      ...base,
      certificates: Array.from({ length: 51 }, (_, index) => `证书-${index}`),
    }),
  ).toEqual({ status: "invalid", reason: "list_invalid" });
});

test("最低工作年限只接受非负整数或未填写", () => {
  expect(
    normalizeSavePersonRequirementRequest({ ...base, minYears: null }),
  ).toMatchObject({ status: "ready", requirement: { minYears: null } });
  expect(
    normalizeSavePersonRequirementRequest({ ...base, minYears: 0 }),
  ).toMatchObject({ status: "ready", requirement: { minYears: 0 } });
  for (const minYears of [-1, 2.5, Number.NaN]) {
    expect(
      normalizeSavePersonRequirementRequest({ ...base, minYears }),
    ).toEqual({ status: "invalid", reason: "number_invalid" });
  }
  expect(
    normalizeSavePersonRequirementRequest({ ...base, minYears: "5" }),
  ).toEqual({ status: "invalid", reason: "malformed" });
});

test("非字符串字段与超长字段分别给出原因", () => {
  expect(
    normalizeSavePersonRequirementRequest({ ...base, titleKeyword: 1 }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeSavePersonRequirementRequest({ ...base, note: "说".repeat(501) }),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
});
