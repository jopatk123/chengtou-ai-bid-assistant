import type { RuleTablesState } from "@chengtou/contracts";

export function ruleTablesActionUnavailable(
  demo: boolean,
  state: RuleTablesState | undefined,
): string | undefined {
  if (demo) return "演示模式仅供预览";
  if (state && !state.available) return state.unavailable;
  return undefined;
}

export function ruleTablesEmptyHint(
  state: RuleTablesState | undefined,
): string {
  if (state && !state.available)
    return state.unavailable ?? "当前不能编制规则表。";
  return "尚未编制规则表。确认目录与评分映射后点「编制 / 刷新」。";
}

export function ruleTablesDescription(
  state: RuleTablesState | undefined,
): string {
  if (state && !state.available)
    return "评分索引与偏离表依赖技术目录，当前不会自动编制。招标文件要求的商务表格请人工核对。";
  return "评分索引与偏离表由程序按已确认目录建行；页码导出时写域，人工只核对叙述格与结论。";
}
