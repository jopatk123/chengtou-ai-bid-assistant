import {
  STEP_LABELS,
  stepsForMode,
  type StepKey,
  type StepStates,
  type WorkMode,
} from "@chengtou/contracts";

export type FormalTodoKind = "confirm" | "stale" | "missing";

export type FormalTodo = {
  id: string;
  kind: FormalTodoKind;
  title: string;
  step: StepKey;
};

export type FormalTodoInput = {
  mode: WorkMode;
  steps: StepStates;
  blockingScoreCount?: number;
};

/**
 * 正式工作台精简待办：只保留当前模式步骤（stepsForMode），
 * 独立商务不含目录；点击条目即可直达对应步骤。
 */
export function formalTodos(input: FormalTodoInput): FormalTodo[] {
  const todos: FormalTodo[] = [];
  let listedGap = false;
  for (const step of stepsForMode(input.mode)) {
    const status = input.steps[step] ?? "not_started";
    if (status === "awaiting_confirmation")
      todos.push({
        id: `formal-confirm-${step}`,
        kind: "confirm",
        title: `${STEP_LABELS[step]}待确认`,
        step,
      });
    else if (status === "stale")
      todos.push({
        id: `formal-stale-${step}`,
        kind: "stale",
        title: `${STEP_LABELS[step]}需复核`,
        step,
      });
    else if (status !== "completed" && !listedGap) {
      todos.push({
        id: `formal-next-${step}`,
        kind: "missing",
        title:
          status === "in_progress"
            ? `继续${STEP_LABELS[step]}`
            : `前往${STEP_LABELS[step]}`,
        step,
      });
      listedGap = true;
    }
    if (step === "outline" && input.blockingScoreCount)
      todos.push({
        id: "formal-outline-uncovered",
        kind: "missing",
        title: `${input.blockingScoreCount} 项技术评分未覆盖`,
        step: "outline",
      });
  }
  return todos;
}
