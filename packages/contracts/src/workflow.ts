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

export const STEPS_BY_MODE: Readonly<Record<WorkMode, readonly StepKey[]>> = {
  full: STEP_KEYS,
  technical: STEPS_WITHOUT_TEMPLATE,
  business: STEP_KEYS,
};

export function stepsForMode(mode: WorkMode): readonly StepKey[] {
  return STEPS_BY_MODE[mode];
}
