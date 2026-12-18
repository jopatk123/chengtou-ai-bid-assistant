import { expect, test } from "vitest";
import type { PersonCandidate } from "@chengtou/contracts";
import {
  hasPreservedSelection,
  personSuggestion,
  suggestPersonAssignments,
  type PersonAssignmentInput,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/facts/personSuggestion";

test("按岗预填明确条件，保留人工核对依据", () => {
  const sourceNote =
    "证书：甲、乙；职称：高级工程师；最低年限：5年；依据：第六条";
  expect(personSuggestion({ label: "负责人", sourceNote })).toEqual({
    role: "负责人",
    certificates: "甲，乙",
    titleKeyword: "高级工程师",
    minYears: "5",
    note: sourceNote,
  });
  expect(
    personSuggestion({
      label: "主管",
      sourceNote: "证书：甲或乙；最低年限：若干",
    }),
  ).toMatchObject({ certificates: "", minYears: "" });
});

function candidate(
  employeeId: string,
  name: string,
  extra: Partial<PersonCandidate> = {},
): PersonCandidate {
  return {
    employeeId,
    name,
    role: null,
    title: null,
    education: null,
    major: null,
    yearsExperience: null,
    certificates: [],
    matches: true,
    gaps: [],
    ...extra,
  };
}

function requirement(
  id: string,
  role: string,
  extra: Partial<PersonAssignmentInput> = {},
): PersonAssignmentInput {
  return {
    id,
    role,
    employeeId: null,
    status: "unselected",
    ...extra,
  };
}

test("单岗沿用现有候选排序，推荐首位符合全部条件的人", () => {
  const suggestions = suggestPersonAssignments(
    [requirement("r1", "项目负责人")],
    {
      r1: [
        candidate("zhang", "张伟", {
          role: "项目负责人",
          yearsExperience: 14,
        }),
        candidate("li", "李娜", {
          matches: false,
          gaps: ["缺少证书：一级建造师"],
        }),
      ],
    },
  );
  expect(suggestions).toEqual([
    {
      requirementId: "r1",
      candidate: expect.objectContaining({ employeeId: "zhang", name: "张伟" }),
      reasons: [
        "符合已录入的证书、职称和年限条件",
        "资信库岗位与投标角色一致",
        "工作年限 14 年",
        "未与其他岗位重复推荐",
      ],
      gaps: [],
      kept: false,
    },
  ]);
});

test("同一人符合多岗时只推荐一次，稀缺岗位优先拿到唯一符合者", () => {
  const zhang = candidate("zhang", "张伟", { yearsExperience: 12 });
  const li = candidate("li", "李娜", { yearsExperience: 8 });
  const suggestions = suggestPersonAssignments(
    [requirement("lead", "项目负责人"), requirement("tech", "技术负责人")],
    {
      lead: [zhang, li],
      tech: [
        zhang,
        candidate("wang", "王强", {
          matches: false,
          gaps: ["职称未包含「高级工程师」"],
        }),
      ],
    },
  );
  expect(
    suggestions.map((row) => [row.requirementId, row.candidate?.employeeId]),
  ).toEqual([
    ["lead", "li"],
    ["tech", "zhang"],
  ]);
  expect(suggestions[0].kept).toBe(false);
  expect(suggestions[1].candidate?.name).toBe("张伟");
});

test("资料已变更的已选人员同样保留占用", () => {
  const zhang = candidate("zhang", "张伟");
  const li = candidate("li", "李娜");
  const suggestions = suggestPersonAssignments(
    [
      requirement("lead", "项目负责人", {
        employeeId: "zhang",
        status: "employee_changed",
      }),
      requirement("tech", "技术负责人"),
    ],
    { lead: [zhang, li], tech: [zhang, li] },
  );
  expect(suggestions[0]).toMatchObject({
    kept: true,
    candidate: { employeeId: "zhang" },
  });
  expect(suggestions[1].candidate?.employeeId).toBe("li");
});

test("已有选择优先保留，且该人不再被其他岗位推荐", () => {
  const zhang = candidate("zhang", "张伟");
  const li = candidate("li", "李娜");
  const suggestions = suggestPersonAssignments(
    [
      requirement("lead", "项目负责人", {
        employeeId: "zhang",
        status: "selected",
      }),
      requirement("tech", "技术负责人"),
    ],
    {
      lead: [zhang, li],
      tech: [zhang, li],
    },
  );
  expect(suggestions[0]).toMatchObject({
    requirementId: "lead",
    kept: true,
    reasons: ["已有选择优先保留"],
    candidate: { employeeId: "zhang" },
  });
  expect(suggestions[1]).toMatchObject({
    requirementId: "tech",
    kept: false,
    candidate: { employeeId: "li" },
  });
});

test("不再符合要求的已选人员仍占用该岗，不自动改派", () => {
  const zhang = candidate("zhang", "张伟", {
    matches: false,
    gaps: ["工作年限 3 年，少于要求的 5 年"],
  });
  const li = candidate("li", "李娜");
  const suggestions = suggestPersonAssignments(
    [
      requirement("lead", "项目负责人", {
        employeeId: "zhang",
        status: "mismatch",
      }),
      requirement("tech", "技术负责人"),
    ],
    {
      lead: [li, zhang],
      tech: [zhang, li],
    },
  );
  expect(suggestions[0]).toMatchObject({
    kept: true,
    candidate: { employeeId: "zhang" },
    gaps: ["工作年限 3 年，少于要求的 5 年"],
  });
  expect(suggestions[1].candidate?.employeeId).toBe("li");
});

test("员工已删除的岗位不保留空缺，可重新推荐其他人", () => {
  const missing = requirement("lead", "项目负责人", {
    employeeId: "missing",
    status: "employee_missing",
  });
  expect(hasPreservedSelection(missing)).toBe(false);
  expect(
    suggestPersonAssignments([missing], {
      lead: [candidate("li", "李娜")],
    })[0],
  ).toMatchObject({
    kept: false,
    candidate: { employeeId: "li" },
  });
});

test("符合全部条件的人优先于有缺口的人；无人符合时展示下一位及缺口", () => {
  const unmatched = candidate("li", "李娜", {
    matches: false,
    gaps: ["缺少证书：注册电气工程师"],
  });
  const matched = candidate("zhang", "张伟");
  expect(
    suggestPersonAssignments(
      [requirement("lead", "项目负责人"), requirement("tech", "技术负责人")],
      {
        lead: [unmatched, matched],
        tech: [matched, unmatched],
      },
    ).map((row) => [row.candidate?.employeeId, row.gaps]),
  ).toEqual([
    ["zhang", []],
    ["li", ["缺少证书：注册电气工程师"]],
  ]);
  expect(
    suggestPersonAssignments([requirement("lead", "项目负责人")], {
      lead: [unmatched],
    })[0],
  ).toMatchObject({
    candidate: { employeeId: "li" },
    reasons: [
      "没有同时符合全部已录入条件且未被占用的人员，按现有排序给出下一位",
    ],
    gaps: ["缺少证书：注册电气工程师"],
    kept: false,
  });
});

test("所有符合条件的人都被占用后不再重复推荐同一人", () => {
  const zhang = candidate("zhang", "张伟");
  const suggestions = suggestPersonAssignments(
    [requirement("lead", "项目负责人"), requirement("tech", "技术负责人")],
    {
      lead: [zhang],
      tech: [zhang],
    },
  );
  expect(suggestions[0].candidate?.employeeId).toBe("zhang");
  expect(suggestions[1]).toMatchObject({
    candidate: null,
    reasons: ["暂无未被其他岗位占用的人员"],
    gaps: [],
    kept: false,
  });
});

test("候选重叠时调配未采纳的建议，让所有岗位都能分到合格人员", () => {
  const a = candidate("a", "甲"),
    b = candidate("b", "乙"),
    c = candidate("c", "丙");
  const result = suggestPersonAssignments(
    [
      requirement("one", "主岗"),
      requirement("two", "副岗"),
      requirement("three", "专岗"),
    ],
    { one: [a, c], two: [b, a], three: [a, b] },
  );
  expect(new Set(result.map((row) => row.candidate?.employeeId))).toEqual(
    new Set(["a", "b", "c"]),
  );
  expect(result[0].candidate?.employeeId).toBe("c");
});
