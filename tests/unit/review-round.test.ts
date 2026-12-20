import { expect, test } from "vitest";
import { linkProofs } from "../../apps/desktop/src/main/modules/writing/score-evidence";
import { vehicleProofs } from "../../apps/desktop/src/main/modules/business/business-proofs";
import {
  confirmationChanges,
  expandProposal,
} from "../../apps/desktop/src/main/modules/writing/scheme-review";
test("车辆按归属及完整车牌唯一匹配，人员跨岗位不能借证", () => {
  const fact = {
    id: "v",
    version: 1,
    label: "车辆 · 闽A·12345",
    groupTitle: "保障车辆",
    value: "本公司自有车辆，闽A·12345",
  };
  const image = { id: "p", name: "机动车登记证书-闽A·12345.png" };
  expect(vehicleProofs([fact], [image])).toEqual([image]);
  expect(vehicleProofs([fact], [image, image])).toEqual([]);
  expect(vehicleProofs([{ ...fact, value: "租赁闽A·12345" }], [image])).toEqual(
    [],
  );
  const docs = [{ name: "李某（技术负责人）", label: "职称证书", hash: "1" }];
  expect(linkProofs({ name: "项目经理", criterion: "" }, "李某", docs)).toEqual(
    [],
  );
  expect(
    linkProofs({ name: "技术负责人", criterion: "" }, "王某", docs),
  ).toEqual([]);
  expect(
    linkProofs({ name: "技术负责人", criterion: "" }, "李某", docs),
  ).toEqual(docs);
});
test("补强排除表格与承诺，复核保留其他标记", () => {
  const text = "项目团队组织现场核验，对现有应用逐项测试。";
  const body = {
    lines: [
      text,
      "|" + text,
      "测试【待复核：确认评分补强】【待核实：原件】",
      "【待复核：确认履约范围】",
    ],
    chapterId: "x",
    title: "实施",
    adoptionId: "a",
    bodyId: "b",
    markdown: true,
    scores: [],
  };
  expect(confirmationChanges(body).map((c) => c.after)).toEqual([
    "测试【待核实：原件】",
  ]);
  const sample = { ...body, lines: body.lines.slice(0, 2) };
  expect(
    expandProposal(sample, 0, "我方承诺一小时内完成安装并进行调试。"),
  ).toBeUndefined();
  expect(
    expandProposal(sample, 1, "现场建立问题台账并记录整改和复查结果。"),
  ).toBeUndefined();
});
