import { expect, test } from "vitest";
import {
  normalizeAddAssetsRequest,
  normalizeAssetId,
} from "../../apps/desktop/src/main/modules/library/asset-request";

test("非对象请求与空路径列表按格式错误拒绝", () => {
  for (const request of [
    null,
    undefined,
    "图片",
    1,
    [],
    { kind: "资质证书", tags: [], paths: [] },
    { kind: "资质证书", tags: [], paths: ["  "] },
    { kind: "资质证书", tags: "正本", paths: ["/tmp/a.png"] },
  ]) {
    expect(normalizeAddAssetsRequest(request)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("分类不在枚举内时单独给出原因", () => {
  for (const kind of ["证书", "", undefined, 1]) {
    expect(
      normalizeAddAssetsRequest({ kind, tags: [], paths: ["/tmp/a.png"] }),
    ).toEqual({ status: "invalid", reason: "kind_invalid" });
  }
});

test("标签去空白、去空项、去重并保持顺序", () => {
  const result = normalizeAddAssetsRequest({
    kind: "人员证书",
    tags: [" 正本 ", "", "正本", "2026"],
    paths: ["/tmp/a.png", "/tmp/b.png"],
  });
  expect(result).toEqual({
    status: "ready",
    request: {
      kind: "人员证书",
      tags: ["正本", "2026"],
      paths: ["/tmp/a.png", "/tmp/b.png"],
    },
  });
});

test("标签数量或长度超限时按格式错误拒绝", () => {
  expect(
    normalizeAddAssetsRequest({
      kind: "资质证书",
      tags: Array.from({ length: 11 }, (_, index) => `标签${index}`),
      paths: ["/tmp/a.png"],
    }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeAddAssetsRequest({
      kind: "资质证书",
      tags: ["标".repeat(31)],
      paths: ["/tmp/a.png"],
    }),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(
    normalizeAddAssetsRequest({
      kind: "资质证书",
      tags: [1],
      paths: ["/tmp/a.png"],
    }),
  ).toEqual({ status: "invalid", reason: "malformed" });
});

test("条目 ID 只接受非空字符串", () => {
  expect(normalizeAssetId(" asset-1 ")).toBe("asset-1");
  for (const value of ["", "   ", null, undefined, 1, {}]) {
    expect(normalizeAssetId(value)).toBeNull();
  }
});
