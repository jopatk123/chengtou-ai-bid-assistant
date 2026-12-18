export const WORK_MODES = ["full", "technical", "business"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const STEP_KEYS = [
  "import",
  "analysis",
  "outline",
  "template",
  "facts",
  "writing",
  "export",
] as const;
export type StepKey = (typeof STEP_KEYS)[number];

/** 步骤的展示名。界面图标和待办文案都从这里取，避免两处各写一套。 */
export const STEP_LABELS: Record<StepKey, string> = {
  import: "导入招标文件",
  analysis: "招标解析",
  outline: "目录编制",
  template: "投标模板",
  facts: "项目事实",
  writing: "写作与回填",
  export: "复核与导出",
};

export const STEP_STATUSES = [
  "not_started",
  "in_progress",
  "awaiting_confirmation",
  "completed",
  "stale",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

const STEPS_WITHOUT_TEMPLATE = STEP_KEYS.filter((key) => key !== "template");
const STEPS_WITHOUT_OUTLINE = STEP_KEYS.filter((key) => key !== "outline");

export const STEPS_BY_MODE: Readonly<Record<WorkMode, readonly StepKey[]>> = {
  full: STEP_KEYS,
  technical: STEPS_WITHOUT_TEMPLATE,
  business: STEPS_WITHOUT_OUTLINE,
};

export function stepsForMode(mode: WorkMode): readonly StepKey[] {
  return STEPS_BY_MODE[mode];
}

/** 当前模式中某步的下一步；末步或不在该模式时为空。 */
export function nextStepForMode(
  mode: WorkMode,
  current: StepKey,
): StepKey | undefined {
  const steps = stepsForMode(mode);
  const index = steps.indexOf(current);
  return index >= 0 ? steps[index + 1] : undefined;
}

/**
 * 把地址栏步骤或旧项目 lastStep 收敛到当前模式仍存在的步骤。
 * 已从该模式去掉的步骤沿主流程顺序回退到最近的前一步。
 */
export function resolveStepForMode(
  mode: WorkMode,
  requested?: StepKey,
  lastStep: StepKey = "import",
): StepKey {
  const available = stepsForMode(mode);
  if (requested && available.includes(requested)) return requested;
  if (!requested && available.includes(lastStep)) return lastStep;
  return rollbackHiddenStep(available, requested ?? lastStep);
}

function rollbackHiddenStep(
  available: readonly StepKey[],
  hidden: StepKey,
): StepKey {
  if (available.includes(hidden)) return hidden;
  const index = STEP_KEYS.indexOf(hidden);
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = STEP_KEYS[i];
    if (previous && available.includes(previous)) return previous;
  }
  return available[0] ?? "import";
}
