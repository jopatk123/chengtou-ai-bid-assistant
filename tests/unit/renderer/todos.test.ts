import { describe, expect, test } from "vitest";
import type { PersonSelectionState } from "@chengtou/contracts";
import {
  buildTodos,
  toTodoTask,
  type TodoInput,
} from "../../../apps/desktop/src/renderer/queries/todos";

function input(overrides: Partial<TodoInput> = {}): TodoInput {
  return {
    steps: {},
    sources: [],
    addenda: [],
    tasks: [],
    personSelection: { requirements: [] },
    ...overrides,
  };
}

function person(
  status: PersonSelectionState["requirements"][number]["status"],
): PersonSelectionState {
  return {
    requirements: [
      {
        id: "p1",
        role: "项目负责人",
        certificates: [],
        titleKeyword: null,
        minYears: null,
        note: null,
        employeeId: null,
        employeeName: null,
        factItemIds: [],
        status,
        gaps: status === "selected" ? [] : ["缺少电工证"],
        updatedAt: "2026-12-12T00:00:00.000Z",
      },
    ],
  };
}

describe("待办汇总", () => {
  test("待确认与待复核按步骤顺序排列并带跳转目标", () => {
    const todos = buildTodos(
      input({ steps: { outline: "awaiting_confirmation", import: "stale" } }),
    );
    expect(
      todos.map(({ id, kind, step, title }) => [id, kind, step, title]),
    ).toEqual([
      ["step-stale-import", "stale", "import", "导入招标文件需复核"],
      ["step-confirm-outline", "confirm", "outline", "目录编制待确认"],
    ]);
  });

  test("转换失败的文件与补遗合并成两条导入待办", () => {
    const todos = buildTodos(
      input({
        sources: [
          {
            id: "s1",
            name: "招标文件.pdf",
            status: "failed",
            error: "PDF 已加密",
          },
          { id: "s2", name: "补遗.docx", status: "converted" },
        ],
        addenda: [
          { key: "a1", decision: "pending" },
          { key: "a2", decision: "pending" },
          { key: "a3", decision: "adopt_revised" },
        ],
      }),
    );
    expect(todos).toEqual([
      {
        id: "source-failed-s1",
        kind: "failed",
        title: "招标文件.pdf 转换失败",
        origin: "PDF 已加密",
        step: "import",
      },
      {
        id: "addenda-pending",
        kind: "confirm",
        title: "2 条补遗或澄清条款待确认",
        origin: "导入 · 未逐条选择以哪份为准时不能锁定范围",
        step: "import",
      },
    ]);
  });

  test("失败和中断的任务按步骤归组，超过三条折叠", () => {
    const tasks = Array.from({ length: 5 }, (_, index) => ({
      id: `t${index}`,
      name: `单节生成 ${index}`,
      status: index === 4 ? "interrupted" : "failed",
      step: "writing" as const,
    }));
    const todos = buildTodos(
      input({
        tasks: [...tasks, { id: "ok", name: "完成", status: "succeeded" }],
      }),
    );
    expect(todos.map(({ id }) => id)).toEqual([
      "task-t0",
      "task-t1",
      "task-t2",
      "task-more-writing",
    ]);
    expect(todos.at(-1)).toMatchObject({
      kind: "failed",
      title: "还有 2 条失败或中断的任务",
      step: "writing",
    });
  });

  test("未覆盖评分和中断的批量写作可分别定位，依据已变化不误报执行失败", () => {
    const batch = toTodoTask({
      id: "b",
      name: "批量写作",
      detail: "已处理 1/3 节",
      status: "failed",
      batchTask: { status: "interrupted" },
    } as Parameters<typeof toTodoTask>[0]);
    const todos = buildTodos(
      input({
        blockingScoreCount: 2,
        tasks: [batch, { ...batch, id: "old", status: "input_changed" }],
      }),
    );
    expect(todos).toMatchObject([
      { step: "outline", title: "2 项技术评分未覆盖" },
      {
        step: "writing",
        title: "批量写作 · 已处理 1/3 节",
        origin: expect.stringContaining("中断"),
      },
    ]);
  });

  test("留占位的事实与未核实的 AI 补全值各自汇总", () => {
    const facts = {
      version: 3,
      defaultStrategy: "placeholder" as const,
      groups: [],
      confirmedVersion: null,
      confirmedAt: null,
      needsReview: false,
      items: [
        {
          id: "f1",
          groupId: "g",
          label: "服务期限",
          value: null,
          valueStrategy: "placeholder" as const,
          sourceKind: "ai" as const,
          sourceRef: {},
          status: "draft" as const,
          sortOrder: 0,
          version: 1,
          verifiedVersion: null,
          verifiedAt: null,
          updatedAt: "2026-12-12T00:00:00.000Z",
        },
        {
          id: "f2",
          groupId: "g",
          label: "项目负责人",
          value: "张三",
          valueStrategy: "fabricate" as const,
          sourceKind: "ai" as const,
          sourceRef: {},
          status: "draft" as const,
          sortOrder: 1,
          version: 2,
          verifiedVersion: null,
          verifiedAt: null,
          updatedAt: "2026-12-12T00:00:00.000Z",
        },
        {
          id: "f3",
          groupId: "g",
          label: "服务电话",
          value: null,
          valueStrategy: "omit" as const,
          sourceKind: "user" as const,
          sourceRef: {},
          status: "confirmed" as const,
          sortOrder: 2,
          version: 1,
          verifiedVersion: 1,
          verifiedAt: "2026-12-12T00:00:00.000Z",
          updatedAt: "2026-12-12T00:00:00.000Z",
        },
      ],
    };
    const todos = buildTodos(input({ facts }));
    expect(
      todos.map(({ id, kind, title, origin }) => [id, kind, title, origin]),
    ).toEqual([
      [
        "facts-placeholder",
        "missing",
        "1 条事实按「留占位」待填写",
        "项目事实 · 服务期限",
      ],
      [
        "facts-unverified",
        "uncertain",
        "1 条 AI 补全值待核实",
        "项目事实 · 项目负责人",
      ],
    ]);
  });

  test("人员的未选定与资料变更沿用人员待办，已选定不产生待办", () => {
    expect(
      buildTodos(input({ personSelection: person("unselected") })),
    ).toEqual([expect.objectContaining({ kind: "missing", step: "facts" })]);
    expect(
      buildTodos(input({ personSelection: person("employee_changed") })).at(0),
    ).toMatchObject({
      kind: "stale",
      title: "项目负责人：员工资料已变更，需重新同步",
    });
    expect(buildTodos(input({ personSelection: person("selected") }))).toEqual(
      [],
    );
  });
});
