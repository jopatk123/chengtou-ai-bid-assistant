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
