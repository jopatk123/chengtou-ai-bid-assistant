import { expect, test } from "vitest";
import { responseIdentifiers } from "../../../apps/desktop/src/renderer/features/workbench/steps/writing/response-identifiers";
const sample = [
  "表：技术和服务要求响应表",
  "| 采购包 | 品目号 | 技术和服务要求 | 投标响应 | 是否偏离及说明 |",
  "| --- | --- | --- | --- | --- |",
  "| 1 | 【待填写】 | 【评审项1】甲 | 【待填写】 | 【待复核】 |",
  "| 1 | 【待填写】 | 【★评审项1】乙 | 记录 | 【待复核】 |",
].join("\n");
test("只填目标列，不碰正文、其他占位或末尾换行", () => {
  const batch = responseIdentifiers(sample + "\n");
  expect(batch?.label).toBe("品目号");
  expect(batch?.count).toBe(2);
  expect(batch?.fill(" 1-2 ")).toBe(
    sample.replaceAll("| 1 | 【待填写】", "| 1 | 1-2") + "\n",
  );
  expect(batch?.fill("A|B")).toBeUndefined();
  expect(batch?.fill("A\nB")).toBeUndefined();
  const blank = responseIdentifiers(
    sample.replaceAll("| 1 |", "| 【待填写】 |"),
  );
  expect(blank?.label).toBe("采购包");
  expect(blank?.fill("1")).toBe(sample);
});
test("混包、已分项、多个表格或内容损坏时不允许批量改写", () => {
  for (const text of [
    sample.replace("| 1 |", "| 2 |"),
    sample.replace("【待填写】", "1-1"),
    sample + "\n" + sample,
    sample.replace("甲", "甲|乙"),
  ])
    expect(responseIdentifiers(text)).toBeUndefined();
});
test("品目号推定值可整列确认，保留响应复核标记", () => {
  const draft = sample.replaceAll("| 1 | 【待填写】", "| 1 | 1-1【待复核】");
  expect(responseIdentifiers(draft)?.fill("1-1")).toBe(
    sample.replaceAll("| 1 | 【待填写】", "| 1 | 1-1"),
  );
});
