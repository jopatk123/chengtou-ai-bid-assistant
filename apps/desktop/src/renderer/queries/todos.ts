import {
  hasFactValue,
  factNeedsVerification,
  STEP_KEYS,
  STEP_LABELS,
  type FactSheet,
  type PersonSelectionState,
  type StepKey,
  type StepStates,
} from "@chengtou/contracts";
import { toPersonTodos } from "./personSelection";
import type { TaskRecord } from "./tasks";
import type { TodoItem } from "./viewModels";

/**
 * 待办面板的汇总规则（FR-PRJ-06）。
 *
 * 待办只做"把散在各步骤的问题集中到一处并能跳回去"：步骤门禁（待确认、待复核）、
 * 转换失败、补遗待确认、失败或中断的任务、事实缺值与 AI 未核实值、人员选择缺口。条目都带目标步骤，
 * 点击即跳到对应步骤，所在位置仍由该步骤自己的界面负责解释。
 */

export interface TodoSourceFile {
  id: string;
  name: string;
  status: "pending" | "converted" | "failed";
  error?: string;
}

export interface TodoAddendum {
  key: string;
  decision: string;
}

export interface TodoTask {
  id: string;
  name: string;
  status: string;
  step?: StepKey;
}

/** 任务中心合并展示多种失败，待办保留中断原因和任务所属章节。 */
export function toTodoTask(task: TaskRecord): TodoTask {
  const raw =
    task.modelTask ??
    task.lengthTask ??
    task.batchTask ??
    task.reviewTask ??
    task.draftTask ??
    task.consistencyTask ??
    task.conflictTask ??
    task.imageTask;
  return {
    id: task.id,
    name: task.detail ? `${task.name} · ${task.detail}` : task.name,
    step: task.step,
    status: raw?.status ?? task.status,
  };
}

export interface TodoInput {
  blockingScoreCount?: number;
  steps: StepStates;
  sources: TodoSourceFile[];
  addenda: TodoAddendum[];
  tasks: TodoTask[];
  personSelection: PersonSelectionState;
  facts?: FactSheet;
}

/** 任务状态里需要用户处理的两种：失败和重启后中断。 */
const taskNeedsAttention = new Set(["failed", "interrupted"]);

/** 单个步骤最多列几条失败任务，其余折成一条"还有 N 条"。 */
const maxTaskTodosPerStep = 3;

const confirmOrigin: Partial<Record<StepKey, string>> = {
  import: "导入 · 标段或补遗尚未确认",
  analysis: "解析 · 必选结果待确认或待补",
  outline: "目录 · 选章或评分映射待确认",
  template: "模版 · 抽章结果待确认",
  facts: "事实 · 事实表待确认",
  writing: "写作 · 正文待采用或待复核",
  export: "导出 · 预检结果待处理",
};

const staleOrigin: Partial<Record<StepKey, string>> = {
  import: "导入 · 源文件或标段变化，需重新核对范围",
  analysis: "解析 · 上游范围或原文变化，需重新执行",
  outline: "目录 · 上游解析或选章变化，旧确认待复核",
  template: "模版 · 上游变化，抽章结果待复核",
  facts: "事实 · 上游解析或目录变化，事实待复核",
  writing: "写作 · 依据或正文变化，正文待复核",
  export: "导出 · 快照依据变化，需重新预检",
};

export function buildTodos(input: TodoInput): TodoItem[] {
  const todos: TodoItem[] = [];
  for (const step of STEP_KEYS) {
    const status = input.steps[step];
    if (status === "awaiting_confirmation")
      todos.push({
        id: `step-confirm-${step}`,
        kind: "confirm",
        title: `${STEP_LABELS[step]}待确认`,
        origin: confirmOrigin[step] ?? "该步骤有待确认的结果",
        step,
      });
    if (status === "stale")
      todos.push({
        id: `step-stale-${step}`,
        kind: "stale",
        title: `${STEP_LABELS[step]}需复核`,
        origin: staleOrigin[step] ?? "上游变化，旧结果需要重新核对",
        step,
      });
  }

  if (input.blockingScoreCount)
    todos.push({
      id: "outline-uncovered",
      kind: "missing",
      title: `${input.blockingScoreCount} 项技术评分未覆盖`,
      origin: "目录 · 分配主响应章节或填写不适用理由",
      step: "outline",
    });

  for (const file of input.sources)
    if (file.status === "failed")
      todos.push({
        id: `source-failed-${file.id}`,
        kind: "failed",
        title: `${file.name} 转换失败`,
        origin: file.error ?? "原件已保存，可重试转换或移除",
        step: "import",
      });

  const pendingAddenda = input.addenda.filter(
    (item) => item.decision === "pending",
  ).length;
  if (pendingAddenda)
    todos.push({
      id: "addenda-pending",
      kind: "confirm",
      title: `${pendingAddenda} 条补遗或澄清条款待确认`,
      origin: "导入 · 未逐条选择以哪份为准时不能锁定范围",
      step: "import",
    });

  const byStep = new Map<StepKey, TodoTask[]>();
  for (const task of input.tasks) {
    if (!taskNeedsAttention.has(task.status)) continue;
    const step = task.step ?? "writing";
    const group = byStep.get(step);
    if (group) group.push(task);
    else byStep.set(step, [task]);
  }
  for (const [step, tasks] of byStep) {
    for (const task of tasks.slice(0, maxTaskTodosPerStep))
      todos.push({
        id: `task-${task.id}`,
        kind: "failed",
        title: task.name,
        origin:
          task.status === "interrupted"
            ? "任务 · 重开后中断，可重试"
            : "任务 · 执行失败，可重试",
        step,
      });
    if (tasks.length > maxTaskTodosPerStep)
      todos.push({
        id: `task-more-${step}`,
        kind: "failed",
        title: `还有 ${tasks.length - maxTaskTodosPerStep} 条失败或中断的任务`,
        origin: "任务中心",
        step,
      });
  }

  // 留占位的事实要用户补值；AI 补全但未核实的事实要用户核对（FR-PRJ-06）。
  const placeholderFacts =
    input.facts?.items.filter(
      (item) =>
        (item.valueStrategy === "inherit"
          ? input.facts?.defaultStrategy
          : item.valueStrategy) === "placeholder" && !hasFactValue(item.value),
    ) ?? [];
  if (placeholderFacts.length)
    todos.push({
      id: "facts-placeholder",
      kind: "missing",
      title: `${placeholderFacts.length} 条事实按「留占位」待填写`,
      origin: `项目事实 · ${placeholderFacts
        .slice(0, 3)
        .map((item) => item.label)
        .join("、")}${placeholderFacts.length > 3 ? " 等" : ""}`,
      step: "facts",
    });
  const unverifiedFacts =
    input.facts?.items.filter(
      // 空值已经在「留占位」里列出，核实无从谈起。
      (item) => hasFactValue(item.value) && factNeedsVerification(item),
    ) ?? [];
  if (unverifiedFacts.length)
    todos.push({
      id: "facts-unverified",
      kind: "uncertain",
      title: `${unverifiedFacts.length} 条 AI 补全值待核实`,
      origin: `项目事实 · ${unverifiedFacts
        .slice(0, 3)
        .map((item) => item.label)
        .join("、")}${unverifiedFacts.length > 3 ? " 等" : ""}`,
      step: "facts",
    });

  todos.push(...toPersonTodos(input.personSelection));
  return todos;
}
