import { expect, test } from "vitest";
import { responseColumnWidths } from "../../apps/desktop/src/main/infra/content/table-column-widths";
import { sectionPreviewBlocks } from "../../apps/desktop/src/main/infra/content/section-html-blocks";
import { convertModelSectionMarkdown } from "../../apps/desktop/src/main/modules/writing/model-section-markdown";
import { responseReviewProblem } from "../../apps/desktop/src/main/modules/writing/response-review";

const headings = ["技术和服务要求", "投标响应", "是否偏离及说明"];
test("逐项响应表预留响应列，余宽归入末列，普通表不受影响", () => {
  expect(responseColumnWidths(headings, 9001)).toEqual([4500, 2700, 1801]);
  expect(responseColumnWidths(["采购包", "品目号", ...headings], 9001)).toEqual(
    [900, 990, 3780, 1980, 1351],
  );
  expect(responseColumnWidths(["姓名", "职位"], 9001)).toBeUndefined();
});

test("校订时允许填表，删除、改写、调换要求或留空都提示复核", () => {
  const result = convertModelSectionMarkdown(
    "sample",
    [
      "表：响应表",
      "|" + headings.join("|") + "|",
      "|---|---|---|",
      "|【评审项1】甲|【待填写】|【待复核】|",
      "|【▲评审项 1】乙|【待填写】|【待复核】|",
    ].join("\n"),
  );
  if (!result.ok) throw new Error(JSON.stringify(result));
  const [table] = sectionPreviewBlocks(result.html);
  if (table.kind !== "table") throw new Error("缺表");
  const check = (rows: string[][]) =>
    responseReviewProblem(result.html, [{ ...table, rows }]);
  const a = [table.rows[0][0], "详见附件", "无偏离"];
  const b = table.rows[1];
  expect(check([a, b])).toBeUndefined();
  expect(check([b, a])).toContain("第 1 项");
  expect(check([a])).toContain("应有 2 项");
  expect(check([a, ["【▲评审项 1】丙", "答复", "无偏离"]])).toContain(
    "第 2 项",
  );
  expect(check([[a[0], " ", "无偏离"], b])).toContain("投标响应");
  expect(responseReviewProblem(result.html, [])).toContain("表头");
});
