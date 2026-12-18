import { expect, test } from "vitest";
import type { RuleTablesState } from "@chengtou/contracts";
import {
  ruleTablesActionUnavailable,
  ruleTablesDescription,
  ruleTablesEmptyHint,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/template/rule-table-availability";

const unavailable =
  "独立商务标没有技术目录，程序不会自动编制评分索引或偏离表。招标文件要求的商务表格请人工核对后填入。";

const idle: RuleTablesState = {
  tables: [],
  issues: [],
  canConfirm: false,
  allConfirmed: false,
  available: true,
};

const business: RuleTablesState = {
  ...idle,
  available: false,
  unavailable,
};

test("演示优先于规则表提示，独立商务标改为提醒人工核对商务表格", () => {
  expect(ruleTablesActionUnavailable(true, business)).toBe("演示模式仅供预览");
  expect(ruleTablesActionUnavailable(false, business)).toBe(unavailable);
  expect(ruleTablesActionUnavailable(false, idle)).toBeUndefined();
  expect(ruleTablesEmptyHint(business)).toBe(unavailable);
  expect(ruleTablesEmptyHint(idle)).toContain("确认目录与评分映射");
  expect(ruleTablesDescription(business)).toContain(
    "招标文件要求的商务表格请人工核对",
  );
  expect(ruleTablesDescription(business)).not.toContain("不适用");
  expect(ruleTablesDescription(idle)).toContain("按已确认目录建行");
});
