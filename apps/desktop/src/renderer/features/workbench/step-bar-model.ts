import {
  STEP_LABELS,
  stepsForMode,
  type StepKey,
  type StepStatus,
  type WorkMode,
} from "@chengtou/contracts";
import type { StepStates } from "../../queries/viewModels";
import { STEP_STATUS_META } from "../shared/labels";

/** 工作台顶栏三阶段。制作阶段内再切解析 / 目录 / 模板 / 事实 / 写作。 */
export const STEP_BAR_STAGES = [
  { id: "import", label: "导入文件", short: "导入", steps: ["import"] },
  {
    id: "craft",
    label: "制作标书",
    short: "制作",
    steps: ["analysis", "outline", "template", "facts", "writing"],
  },
  { id: "export", label: "检查与导出", short: "导出", steps: ["export"] },
] as const;

export type StepBarStage = (typeof STEP_BAR_STAGES)[number];

export function visibleStepsForStage(stage: StepBarStage, mode: WorkMode) {
  const allowed = new Set<StepKey>(stepsForMode(mode));
  return stage.steps.filter((key) => allowed.has(key));
}

export function resolvedStepStatus(
  key: StepKey,
  steps: StepStates,
  generating = false,
): StepStatus {
  if (key === "outline" && generating) return "in_progress";
  return steps[key] ?? "not_started";
}

export function stepStatusLabel(
  key: StepKey,
  status: StepStatus,
  options: { generating?: boolean; blocking?: number; steps: StepStates },
) {
  if (key === "outline") {
    if (options.generating) return "生成中";
    if (status === "not_started")
      return options.steps.analysis === "completed" ? "待生成" : "待解析";
    if (status === "in_progress" && options.blocking)
      return `${options.blocking} 项待处理`;
  }
  return STEP_STATUS_META[status].label;
}

/** 与既有 e2e 约定一致：完整步骤名 + 空格 + 状态文案。 */
export function stepAccessibleName(key: StepKey, statusLabel: string) {
  return `${STEP_LABELS[key]} ${statusLabel}`;
}

export function locatePendingStep(
  keys: readonly StepKey[],
  statusOf: (key: StepKey) => StepStatus,
) {
  return (
    keys.find((key) => {
      const status = statusOf(key);
      return status === "stale" || status === "awaiting_confirmation";
    }) ??
    keys.find((key) => statusOf(key) === "in_progress") ??
    keys.find((key) => statusOf(key) === "not_started")
  );
}

export function targetStepForStage(
  stage: StepBarStage,
  mode: WorkMode,
  statusOf: (key: StepKey) => StepStatus,
) {
  const members = visibleStepsForStage(stage, mode);
  return members.length <= 1
    ? members[0]
    : (locatePendingStep(members, statusOf) ?? members[0]);
}

export function stageAggregateStatus(
  keys: readonly StepKey[],
  statusOf: (key: StepKey) => StepStatus,
): StepStatus {
  if (keys.some((key) => statusOf(key) === "stale")) return "stale";
  if (keys.some((key) => statusOf(key) === "awaiting_confirmation"))
    return "awaiting_confirmation";
  if (keys.length > 0 && keys.every((key) => statusOf(key) === "completed"))
    return "completed";
  if (keys.length === 0 || keys.every((key) => statusOf(key) === "not_started"))
    return "not_started";
  return "in_progress";
}
