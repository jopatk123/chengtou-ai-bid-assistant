import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  factNeedsVerification,
  type SaveFactSheetRequest,
} from "@chengtou/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  confirmFactSheet,
  readFactSheet,
  saveFactSheet,
  verifyFactItems,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { prepareWritingProject } from "./support/writing-project";

const groups: SaveFactSheetRequest["groups"] = [
  { id: "g-company", title: "公司信息" },
  { id: "g-people", title: "人员配置" },
];
const items: SaveFactSheetRequest["items"] = [
  {
    id: "f-name",
    groupId: "g-company",
    label: "投标人名称",
    value: "福建省二建建设集团有限公司",
    valueStrategy: "inherit",
    sourceKind: "credential",
    sourceRef: { note: "资信库 · 企业基本信息" },
  },
  {
    id: "f-lead",
    groupId: "g-people",
    label: "项目负责人",
    value: "张伟，电气工程高级工程师",
    valueStrategy: "inherit",
    sourceKind: "credential",
    sourceRef: { note: "资信库 · 员工" },
  },
];

let root: string;
let folder: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fact-sheet-"));
  const store = new ProjectStore(root);
  folder = store.projectFolder(store.create("事实表测试").id);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

test("新项目事实表为空，保存后按顺序落库并递增版本", () => {
  expect(readFactSheet(folder)).toEqual({
    version: 0,
    defaultStrategy: "placeholder",
    groups: [],
    items: [],
    confirmedVersion: null,
    confirmedAt: null,
    needsReview: false,
  });

  const saved = saveFactSheet(folder, {
    expectedVersion: 0,
    defaultStrategy: "omit",
    groups,
    items,
  });
  expect(saved.status).toBe("saved");
  if (saved.status !== "saved") throw new Error("应保存成功");
  expect(saved.sheet.version).toBe(1);
  expect(saved.sheet.defaultStrategy).toBe("omit");
  expect(
    saved.sheet.groups.map(({ id, sortOrder }) => [id, sortOrder]),
  ).toEqual([
    ["g-company", 0],
    ["g-people", 1],
  ]);
  expect(
    saved.sheet.items.map(({ id, status, version, sortOrder }) => [
      id,
      status,
      version,
      sortOrder,
    ]),
  ).toEqual([
    ["f-name", "draft", 1, 0],
    ["f-lead", "draft", 1, 1],
  ]);
  expect(saved.sheet.items[1].sourceRef).toEqual({ note: "资信库 · 员工" });
  expect(readFactSheet(folder)).toEqual(saved.sheet);
});

test("内容不变时重复保存不递增版本，过期版本返回冲突", () => {
  saveFactSheet(folder, { expectedVersion: 0, groups, items });

  const repeated = saveFactSheet(folder, { expectedVersion: 1, groups, items });
  expect(repeated.status).toBe("saved");
  if (repeated.status !== "saved") throw new Error("应保存成功");
  expect(repeated.sheet.version).toBe(1);
  expect(repeated.sheet.items.map(({ version }) => version)).toEqual([1, 1]);

  const conflict = saveFactSheet(folder, {
    expectedVersion: 0,
    groups,
    items: [],
  });
  expect(conflict.status).toBe("conflict");
  expect(conflict.sheet.version).toBe(1);
  expect(conflict.sheet.items).toHaveLength(2);
});

test("确认事实表后修改只影响被改条目，并要求重新确认", () => {
  expect(() => confirmFactSheet(folder, { expectedVersion: 0 })).toThrow(
    "事实表为空，请先填写事实。",
  );

  saveFactSheet(folder, { expectedVersion: 0, groups, items });
  expect(confirmFactSheet(folder, { expectedVersion: 0 }).status).toBe(
    "conflict",
  );
  const confirmed = confirmFactSheet(folder, { expectedVersion: 1 });
  expect(confirmed.status).toBe("confirmed");
  if (confirmed.status !== "confirmed") throw new Error("应确认成功");
  expect(confirmed.sheet.confirmedVersion).toBe(1);
  expect(confirmed.sheet.confirmedAt).toBeTruthy();
  expect(confirmed.sheet.needsReview).toBe(false);
  expect(confirmed.sheet.items.map(({ status }) => status)).toEqual([
    "confirmed",
    "confirmed",
  ]);

  const changed = saveFactSheet(folder, {
    expectedVersion: 1,
    groups,
    items: [items[0], { ...items[1], value: "林晓峰，电气自动化工程师" }],
  });
  expect(changed.status).toBe("saved");
  if (changed.status !== "saved") throw new Error("应保存成功");
  expect(changed.sheet.version).toBe(2);
  expect(changed.sheet.confirmedVersion).toBe(1);
  expect(changed.sheet.needsReview).toBe(true);
  expect(
    changed.sheet.items.map(({ id, status, version }) => [id, status, version]),
  ).toEqual([
    ["f-name", "confirmed", 1],
    ["f-lead", "draft", 2],
  ]);

  const reconfirmed = confirmFactSheet(folder, { expectedVersion: 2 });
  expect(reconfirmed.status).toBe("confirmed");
  expect(reconfirmed.sheet.needsReview).toBe(false);
  expect(reconfirmed.sheet.confirmedVersion).toBe(2);
  expect(reconfirmed.sheet.items.map(({ status }) => status)).toEqual([
    "confirmed",
    "confirmed",
  ]);
});

test("只调顺序不算修改事实，版本和确认状态保持不变", () => {
  saveFactSheet(folder, { expectedVersion: 0, groups, items });
  confirmFactSheet(folder, { expectedVersion: 1 });

  const reordered = saveFactSheet(folder, {
    expectedVersion: 1,
    groups,
    items: [items[1], items[0]],
  });
  expect(reordered.status).toBe("saved");
  if (reordered.status !== "saved") throw new Error("应保存成功");
  expect(reordered.sheet.version).toBe(1);
  expect(reordered.sheet.needsReview).toBe(false);
  expect(
    reordered.sheet.items.map(({ id, status, sortOrder }) => [
      id,
      status,
      sortOrder,
    ]),
  ).toEqual([
    ["f-lead", "confirmed", 0],
    ["f-name", "confirmed", 1],
  ]);
});

test("事实步骤状态由服务期限和事实表确认共同推导", async () => {
  const project = await prepareWritingProject();
  try {
    const store = new ProjectStore(project.root);
    expect(store.open(project.id)?.steps.facts).toBe("completed");

    saveFactSheet(project.folder, { expectedVersion: 0, groups, items });
    expect(store.open(project.id)?.steps.facts).toBe("awaiting_confirmation");

    confirmFactSheet(project.folder, { expectedVersion: 1 });
    expect(store.open(project.id)?.steps.facts).toBe("completed");

    saveFactSheet(project.folder, {
      expectedVersion: 1,
      groups,
      items: [items[0], { ...items[1], value: "林晓峰，电气自动化工程师" }],
    });
    expect(store.open(project.id)?.steps.facts).toBe("stale");
  } finally {
    project.cleanup();
  }
});

test("删除分组和条目后表版本递增，引用已删分组的条目被拒绝", () => {
  saveFactSheet(folder, { expectedVersion: 0, groups, items });

  const removed = saveFactSheet(folder, {
    expectedVersion: 1,
    groups: [groups[0]],
    items: [items[0]],
  });
  expect(removed.status).toBe("saved");
  if (removed.status !== "saved") throw new Error("应保存成功");
  expect(removed.sheet.version).toBe(2);
  expect(removed.sheet.groups.map(({ id }) => id)).toEqual(["g-company"]);
  expect(removed.sheet.items.map(({ id }) => id)).toEqual(["f-name"]);

  expect(() =>
    saveFactSheet(folder, {
      expectedVersion: 2,
      groups: [groups[0]],
      items: [items[1]],
    }),
  ).toThrow("事实条目引用了不存在的分组。");
});

const aiItems: SaveFactSheetRequest["items"] = [
  {
    id: "f-ai",
    groupId: "g-company",
    label: "拟派技术负责人",
    value: "林晓峰，电气自动化工程师",
    valueStrategy: "inherit",
    sourceKind: "ai",
    sourceRef: { note: "AI 补全，待人工核对" },
  },
  items[0],
];

test("核实 AI 补全值推进条目版本，重复核实不再推进，内容再变后重新待核实", () => {
  saveFactSheet(folder, { expectedVersion: 0, groups, items: aiItems });
  confirmFactSheet(folder, { expectedVersion: 1 });
  expect(
    readFactSheet(folder).items.map(({ version, verifiedVersion }) => [
      version,
      verifiedVersion,
    ]),
  ).toEqual([
    [1, null],
    [1, null],
  ]);

  const verified = verifyFactItems(folder, {
    expectedVersion: 1,
    itemIds: ["f-ai"],
  });
  expect(verified.status).toBe("verified");
  if (verified.status !== "verified") throw new Error("应核实成功");
  const [ai, manual] = verified.sheet.items;
  expect([ai.version, ai.verifiedVersion, ai.verifiedAt]).toEqual([
    2,
    2,
    expect.any(String),
  ]);
  expect(factNeedsVerification(ai)).toBe(false);
  // 非 AI 来源的条目不需要核实。
  expect(factNeedsVerification(manual)).toBe(false);
  // 核实不是内容修改：表版本与确认状态不变。
  expect(verified.sheet.version).toBe(1);
  expect(verified.sheet.needsReview).toBe(false);

  // 已核实当前版本的条目重复核实不再推进版本。
  expect(
    verifyFactItems(folder, { expectedVersion: 1, itemIds: ["f-ai"] }).status,
  ).toBe("verified");
  expect(readFactSheet(folder).items[0].version).toBe(2);

  expect(() =>
    verifyFactItems(folder, { expectedVersion: 1, itemIds: ["f-name"] }),
  ).toThrow("只有 AI 补全的条目需要核实。");
  expect(() =>
    verifyFactItems(folder, { expectedVersion: 1, itemIds: ["f-missing"] }),
  ).toThrow("事实条目不存在");
  expect(
    verifyFactItems(folder, { expectedVersion: 0, itemIds: ["f-ai"] }).status,
  ).toBe("conflict");

  const changed = saveFactSheet(folder, {
    expectedVersion: 1,
    groups,
    items: [{ ...aiItems[0], value: "林晓峰（已核对）" }, aiItems[1]],
  });
  expect(changed.status).toBe("saved");
  if (changed.status !== "saved") throw new Error("应保存成功");
  expect(changed.sheet.items[0]).toMatchObject({
    version: 3,
    verifiedVersion: 2,
  });
  expect(factNeedsVerification(changed.sheet.items[0])).toBe(true);
});
