import { expect, test } from "vitest";
import {
  constructionCredentials,
  qualificationConflict,
} from "../../apps/desktop/src/main/modules/business/construction-credentials";
import type { BusinessDraftSnapshot } from "@chengtou/contracts";
const clauses = [
  "投标人须具备有效的不低于贰级建筑工程施工总承包",
  "资质和《施工企业安全生产许可证》。",
  "项目负责人（即项目经理，下同）须具备",
  "有效的不低于壹级建筑工程专业注册建造师执业资格，并具备有效的安全生产考",
  "核合格证书（B 证）。",
];
const fields: BusinessDraftSnapshot["fields"] = [
  { name: "资质等级", value: "建筑工程施工总承包一级" },
  {
    name: "资质证书",
    kind: "attachment",
    status: "filled",
    image_ids_json: '["cert"]',
  },
  {
    name: "安全生产许可证",
    kind: "attachment",
    status: "filled",
    image_ids_json: '["safe"]',
  },
  { name: "一级建造师注册编号", value: "闽123456789" },
  { name: "项目负责人", value: "李某" },
  {
    name: "李某（项目经理）",
    status: "filled",
    person_proofs: '["证书-B证"]',
    image_ids_json: '["b"]',
  },
];
function check(rows: typeof fields, texts = clauses, level = "壹") {
  return constructionCredentials(
    texts.map((text, ordinal) => ({ text, ordinal, kind: "paragraph" })),
    rows,
    [{ id: "cert", name: "建筑工程施工总承包" + level + "级资质证书.png" }],
    (f) => String(f.value ?? ""),
  );
}
test("同类等级按大写数字归一化，附件名冲突提示，其他专业不混入", () => {
  expect(check(fields)).toEqual([]);
  expect(check(fields, clauses, "二").join()).toContain("标为贰级");
  expect(
    qualificationConflict("建筑工程施工总承包一级", [
      "市政公用工程施工总承包贰级.png",
    ]),
  ).toBeUndefined();
  expect(
    check(
      [{ ...fields[0], value: "建筑工程施工总承包叁级" }, ...fields.slice(1)],
      clauses,
      "叁",
    ).join(),
  ).toContain("低于招标要求");
});
test("项目经理缺件按招标条款提示，其他人的 B 证不能顶替", () => {
  const rows = [
    fields[0],
    fields[1],
    fields[4],
    { ...fields[5], name: "另一人（项目经理）" },
  ];
  expect(check(rows).join()).toMatch(/安全生产许可证.*注册编号.*李某.*B证/u);
  expect(
    check(rows, ["专职安全员须具备安全生产考核合格证书（C 证）。"]),
  ).toEqual([]);
  expect(
    check([{ ...fields[5], person_proofs: "[" }, ...fields.slice(0, 5)]).join(),
  ).toContain("B证");
});
