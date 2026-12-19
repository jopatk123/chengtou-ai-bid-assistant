import { expect, test } from "vitest";
import { matchProofs } from "../../apps/desktop/src/main/modules/business/business-proofs";
import { performanceGroups } from "../../apps/desktop/src/main/modules/business/performance-proofs";
import { loadCredentialLibrary } from "../../apps/desktop/src/main/modules/business/credential-resolver";
const project = {
  id: "a",
  label: "港区项目",
  groupTitle: "业绩",
  value: "甲公司，12 万元，2023-01 至 2024-05",
  version: 1,
};
const library = {
  ...loadCredentialLibrary(null),
  assets: [
    { id: "1", name: "业绩-港区-合同.png" },
    { id: "2", name: "业绩-新港区-合同.png" },
  ],
};
test("凭证只选截止月之前六个月，重复或缺面不混用", () => {
  const assets = [4, 5, 11].map((m) => ({
    id: String(m),
    name: "2025年" + m + "月纳税凭证.png",
  }));
  const pattern = /纳税凭证$/u;
  expect(matchProofs(assets, [pattern], 2025 * 12 + 11)).toEqual([assets[1]]);
  expect(matchProofs(assets, [pattern])).toEqual([]);
  expect(matchProofs(assets, [pattern, /身份证/u], 2025 * 12 + 11)).toEqual([]);
});
test("业绩按项目唯一匹配，不能从履行时间推断签约日期", () => {
  const [one] = performanceGroups([project], library, true);
  expect(one.assets.map((a) => a.id)).toEqual(["1"]);
  expect(one.summary).not.toContain("签约日期");
  expect(one.warning).toContain("缺公告网址");
  expect(
    performanceGroups(
      [project, { ...project, label: "港区" }],
      library,
      true,
    ).every((g) => !g.assets.length),
  ).toBe(true);
});
test("资信库显式关联优先，缺图或合同冲突不回退文件名", () => {
  const record = {
    id: "p",
    projectName: project.label,
    amountWan: 12,
    clientName: "甲公司",
    completedAt: "2024-01",
    role: null,
    description: null,
    proofAssetIds: ["3"],
    updatedAt: "",
  };
  const data = { ...library, performances: [record] };
  expect(performanceGroups([project], data, false)[0].assets).toHaveLength(0);
  const linked = {
    ...data,
    assets: [...data.assets, { id: "3", name: "原件.jpg" }],
  };
  expect(
    performanceGroups(
      [{ ...project, value: record.projectName }],
      linked,
      false,
    )[0].assets.map((a) => a.id),
  ).toEqual(["3"]);
  expect(
    performanceGroups(
      [project],
      { ...linked, performances: [{ ...record, amountWan: 21 }] },
      false,
    )[0].assets,
  ).toHaveLength(0);
});
