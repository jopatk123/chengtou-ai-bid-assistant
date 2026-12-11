import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  readFactSheet,
  saveFactSheet,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import {
  clearPersonSelection,
  deletePersonRequirement,
  listPersonCandidates,
  readPersonSelection,
  savePersonRequirement,
  selectPerson,
} from "../../apps/desktop/src/main/modules/facts/person-selection";
import {
  deleteLibraryEmployee,
  saveLibraryEmployee,
} from "../../apps/desktop/src/main/modules/library/employees";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

let root: string;
let folder: string;
let libraryFile: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "person-selection-"));
  const store = new ProjectStore(root);
  folder = store.projectFolder(store.create("人员选择测试").id);
  libraryFile = join(root, "library", "library.db");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function addEmployee(
  name: string,
  overrides: Parameters<typeof saveLibraryEmployee>[1] = {},
): string {
  const saved = saveLibraryEmployee(libraryFile, {
    name,
    role: null,
    title: null,
    education: null,
    major: null,
    yearsExperience: null,
    certificates: [],
    photoAssetId: null,
    bio: null,
    ...(overrides as object),
  });
  if (saved.status !== "saved") throw new Error("员工保存应成功");
  return saved.employee.id;
}

function addRequirement(role: string, extra: object = {}) {
  const saved = savePersonRequirement(folder, libraryFile, {
    role,
    certificates: [],
    titleKeyword: null,
    minYears: null,
    note: null,
    ...extra,
  });
  if (saved.status !== "saved") throw new Error("人员要求保存应成功");
  return saved.state.requirements.find((row) => row.role === role)!;
}

function sheetVersion(): number {
  return readFactSheet(folder).version;
}

test("新项目没有人员要求；新增要求后按角色给出候选", () => {
  expect(readPersonSelection(folder, libraryFile)).toEqual({
    requirements: [],
  });
  const qualified = addEmployee("张伟", {
    title: "电气工程高级工程师",
    yearsExperience: 12,
    certificates: ["注册电气工程师"],
  });
  const unqualified = addEmployee("李娜", {
    title: "工程师",
    yearsExperience: 3,
    certificates: [],
  });
  const requirement = addRequirement("项目负责人", {
    certificates: ["注册电气工程师"],
    titleKeyword: "高级工程师",
    minYears: 5,
  });
  expect(requirement).toMatchObject({
    role: "项目负责人",
    employeeId: null,
    employeeName: null,
    factItemIds: [],
    status: "unselected",
    gaps: [],
  });

  const candidates = listPersonCandidates(folder, libraryFile, requirement.id);
  expect(candidates.map((candidate) => candidate.employeeId)).toEqual([
    qualified,
    unqualified,
  ]);
  expect(candidates[0]).toMatchObject({
    name: "张伟",
    matches: true,
    gaps: [],
  });
  expect(candidates[1]).toMatchObject({
    name: "李娜",
    matches: false,
    gaps: [
      "缺少证书：注册电气工程师",
      "职称未包含「高级工程师」",
      "工作年限 3 年，少于要求的 5 年",
    ],
  });
});

test("选中员工后写入人员事实，来源指向资信库员工", () => {
  const employeeId = addEmployee("张伟", {
    title: "电气工程高级工程师",
    education: "本科",
    major: "电气工程及其自动化",
    yearsExperience: 12,
    certificates: ["注册电气工程师", "一级建造师"],
  });
  const requirement = addRequirement("项目负责人");

  const result = selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  expect(result.status).toBe("selected");
  if (result.status !== "selected") return;
  expect(result.state.requirements[0]).toMatchObject({
    employeeId,
    employeeName: "张伟",
    status: "selected",
    gaps: [],
  });
  expect(result.state.requirements[0].factItemIds).toHaveLength(6);

  const sheet = readFactSheet(folder);
  expect(sheet.groups.map((group) => group.title)).toEqual(["人员配置"]);
  expect(
    sheet.items.map((item) => [item.label, item.value, item.sourceKind]),
  ).toEqual([
    ["项目负责人姓名", "张伟", "credential"],
    ["项目负责人职称", "电气工程高级工程师", "credential"],
    ["项目负责人学历", "本科", "credential"],
    ["项目负责人专业", "电气工程及其自动化", "credential"],
    ["项目负责人工作年限", "12", "credential"],
    ["项目负责人证书", "注册电气工程师、一级建造师", "credential"],
  ]);
  expect(sheet.items[0].sourceRef).toEqual({ note: "资信库 · 员工「张伟」" });
});

test("员工缺值的人员条目按省略处理，不写入占位或编造值", () => {
  const employeeId = addEmployee("王强");
  const requirement = addRequirement("技术负责人");
  const result = selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  if (result.status !== "selected") throw new Error("选择应成功");
  const items = readFactSheet(folder).items;
  expect(items.map((item) => item.value)).toEqual([
    "王强",
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(items.slice(1).every((item) => item.valueStrategy === "omit")).toBe(
    true,
  );
});

test("不满足资格要求的员工不能选中，事实表不变", () => {
  const employeeId = addEmployee("李娜", { yearsExperience: 3 });
  const requirement = addRequirement("项目负责人", { minYears: 5 });
  const version = sheetVersion();

  expect(
    selectPerson(folder, libraryFile, {
      requirementId: requirement.id,
      employeeId,
      expectedFactVersion: version,
    }),
  ).toEqual({
    status: "mismatch",
    gaps: ["工作年限 3 年，少于要求的 5 年"],
  });
  expect(readFactSheet(folder).version).toBe(version);
  expect(
    readPersonSelection(folder, libraryFile).requirements[0],
  ).toMatchObject({ status: "unselected", employeeId: null });
});

test("员工资料变更后需重新同步，删除后进入缺失", () => {
  const employeeId = addEmployee("张伟", { title: "高级工程师" });
  const requirement = addRequirement("项目负责人");
  const selected = selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  if (selected.status !== "selected") throw new Error("选择应成功");

  saveLibraryEmployee(libraryFile, {
    id: employeeId,
    name: "张伟",
    role: null,
    title: "正高级工程师",
    education: null,
    major: null,
    yearsExperience: null,
    certificates: [],
    photoAssetId: null,
    bio: null,
  });
  expect(
    readPersonSelection(folder, libraryFile).requirements[0],
  ).toMatchObject({ status: "employee_changed", gaps: [] });

  const reselected = selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  if (reselected.status !== "selected") throw new Error("重新选择应成功");
  expect(
    readFactSheet(folder).items.map((item) => [item.label, item.value]),
  ).toEqual([
    ["项目负责人姓名", "张伟"],
    ["项目负责人职称", "正高级工程师"],
    ["项目负责人学历", null],
    ["项目负责人专业", null],
    ["项目负责人工作年限", null],
    ["项目负责人证书", null],
  ]);

  expect(deleteLibraryEmployee(libraryFile, employeeId)).toEqual({
    status: "deleted",
  });
  expect(
    readPersonSelection(folder, libraryFile).requirements[0],
  ).toMatchObject({
    status: "employee_missing",
    employeeName: "张伟",
    gaps: ["选中的员工已不在资信库"],
  });
});

test("改选其他员工时旧人员条目被替换，不留重复", () => {
  const first = addEmployee("张伟", { title: "高级工程师" });
  const second = addEmployee("李娜", { title: "工程师" });
  const requirement = addRequirement("项目负责人");
  selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId: first,
    expectedFactVersion: sheetVersion(),
  });
  const result = selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId: second,
    expectedFactVersion: sheetVersion(),
  });
  if (result.status !== "selected") throw new Error("改选应成功");
  const sheet = readFactSheet(folder);
  expect(sheet.items).toHaveLength(6);
  expect(sheet.items[0]).toMatchObject({
    label: "项目负责人姓名",
    value: "李娜",
  });
});

test("清除选择与删除要求都会移除它写入的人员事实", () => {
  const employeeId = addEmployee("张伟");
  const first = addRequirement("项目负责人");
  const second = addRequirement("技术负责人");
  selectPerson(folder, libraryFile, {
    requirementId: first.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  selectPerson(folder, libraryFile, {
    requirementId: second.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  expect(readFactSheet(folder).items).toHaveLength(12);

  const cleared = clearPersonSelection(folder, libraryFile, {
    requirementId: first.id,
    expectedFactVersion: sheetVersion(),
  });
  if (cleared.status !== "cleared") throw new Error("清除应成功");
  expect(cleared.state.requirements[0]).toMatchObject({
    status: "unselected",
    employeeId: null,
    factItemIds: [],
  });
  expect(readFactSheet(folder).items).toHaveLength(6);

  const deleted = deletePersonRequirement(folder, libraryFile, {
    requirementId: second.id,
    expectedFactVersion: sheetVersion(),
  });
  if (deleted.status !== "deleted") throw new Error("删除应成功");
  expect(deleted.state.requirements).toMatchObject([
    { role: "项目负责人", status: "unselected" },
  ]);
  expect(readFactSheet(folder).items).toEqual([]);
});

test("角色改名后已写入的人员条目名称随之更新", () => {
  const employeeId = addEmployee("张伟");
  const requirement = addRequirement("项目负责人");
  selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });

  const saved = savePersonRequirement(folder, libraryFile, {
    id: requirement.id,
    role: "技术负责人",
    certificates: [],
    titleKeyword: null,
    minYears: null,
    note: null,
  });
  if (saved.status !== "saved") throw new Error("改名应成功");
  expect(saved.state.requirements[0]).toMatchObject({
    role: "技术负责人",
    status: "selected",
  });
  expect(readFactSheet(folder).items.map((item) => item.label)).toEqual([
    "技术负责人姓名",
    "技术负责人职称",
    "技术负责人学历",
    "技术负责人专业",
    "技术负责人工作年限",
    "技术负责人证书",
  ]);
});

test("角色重名、未知员工、未知要求和版本不符都不写入", () => {
  const employeeId = addEmployee("张伟");
  const requirement = addRequirement("项目负责人");
  expect(
    savePersonRequirement(folder, libraryFile, {
      role: "项目负责人",
      certificates: [],
      titleKeyword: null,
      minYears: null,
      note: null,
    }),
  ).toEqual({ status: "invalid", reason: "duplicate_role" });
  expect(
    savePersonRequirement(folder, libraryFile, {
      id: "不存在的要求",
      role: "技术负责人",
      certificates: [],
      titleKeyword: null,
      minYears: null,
      note: null,
    }),
  ).toEqual({ status: "not_found" });

  const version = sheetVersion();
  expect(
    selectPerson(folder, libraryFile, {
      requirementId: requirement.id,
      employeeId: "不存在的员工",
      expectedFactVersion: version,
    }),
  ).toEqual({ status: "not_found" });
  expect(
    selectPerson(folder, libraryFile, {
      requirementId: "不存在的要求",
      employeeId,
      expectedFactVersion: version,
    }),
  ).toEqual({ status: "not_found" });
  expect(
    selectPerson(folder, libraryFile, {
      requirementId: requirement.id,
      employeeId,
      expectedFactVersion: version + 1,
    }),
  ).toMatchObject({ status: "conflict" });
  expect(
    clearPersonSelection(folder, libraryFile, {
      requirementId: "不存在的要求",
      expectedFactVersion: version,
    }),
  ).toEqual({ status: "not_found" });
  expect(
    deletePersonRequirement(folder, libraryFile, {
      requirementId: "不存在的要求",
      expectedFactVersion: version,
    }),
  ).toEqual({ status: "not_found" });

  expect(readFactSheet(folder).version).toBe(version);
  expect(readPersonSelection(folder, libraryFile).requirements).toHaveLength(1);
});

test("事实表里已有同名人工条目时不覆盖", () => {
  const employeeId = addEmployee("张伟");
  const requirement = addRequirement("项目负责人");
  const selected = selectPerson(folder, libraryFile, {
    requirementId: requirement.id,
    employeeId,
    expectedFactVersion: sheetVersion(),
  });
  if (selected.status !== "selected") throw new Error("选择应成功");
  const cleared = clearPersonSelection(folder, libraryFile, {
    requirementId: requirement.id,
    expectedFactVersion: sheetVersion(),
  });
  if (cleared.status !== "cleared") throw new Error("清除应成功");

  // 人工补一条同名条目后再次选择，不能覆盖它。
  const sheet = readFactSheet(folder);
  saveFactSheet(folder, {
    expectedVersion: sheet.version,
    groups: [{ id: "g-people", title: "人员配置" }],
    items: [
      {
        id: "f-manual",
        groupId: "g-people",
        label: "项目负责人姓名",
        value: "人工填写",
        valueStrategy: "inherit",
        sourceKind: "user",
        sourceRef: { note: "人工录入" },
      },
    ],
  });

  expect(
    selectPerson(folder, libraryFile, {
      requirementId: requirement.id,
      employeeId,
      expectedFactVersion: sheetVersion(),
    }),
  ).toEqual({ status: "label_taken", label: "项目负责人姓名" });
  expect(
    readFactSheet(folder).items.map((item) => [item.label, item.value]),
  ).toEqual([["项目负责人姓名", "人工填写"]]);
});
