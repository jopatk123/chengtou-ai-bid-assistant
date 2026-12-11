import {
  buildMessages as assembleMessages,
  citationRule,
  commonWritingRules,
} from "./v1";

export { checkReply, outputSchema, type SectionReply } from "./v1";

export const promptId = "writing.section:v2";

/** 正文可用块与块间分隔；v4 起配图块另行规定。 */
export const bodyFormatRule =
  "body 使用段落、单层连续编号或项目列表、简单星号加粗或强调。不同块之间留空行。";

/** 正文不写的标记。 */
export const bodyLimitsRule = "不用标题、原始 HTML、链接、代码块、嵌套列表";

export const bodyRule = `${bodyFormatRule}${bodyLimitsRule}或图片。`;

/** 表格写法；单节写作按计划决定有无，调整长度时按原文决定有无。 */
export const tableFormatRule =
  "先单独一行写「表：题名」，接着写列标题、分隔行、数据行，每行两端均有竖线。分隔行中每列使用 ---。数据行至少一行，列数与表头相同；不合并单元格、不写对齐标记。表内内容使用同样的依据，不因填表增补事实。";

export const tableRule =
  "计划 wantsTable 为 true 时加一张带列标题的表格，为 false 时不使用表格。" +
  tableFormatRule;

export const system = [
  ...commonWritingRules,
  "只返回一个 JSON 对象，含 format、body 和 citationIds。format 固定为 markdown。",
  bodyRule,
  tableRule,
  citationRule,
].join("\n");

export function buildMessages(review: { materialJson: string }) {
  return assembleMessages(review, system);
}

export const examples = [
  {
    format: "markdown",
    body: [
      "服务期限为十二个月。",
      "",
      "表：巡检与复核记录",
      "| 环节 | 记录内容 |",
      "| --- | --- |",
      "| 巡检 | 记录巡检结果 |",
      "| 复核 | 核对异常处置记录 |",
    ].join("\n"),
    citationIds: ["source-1", "source-2"],
  },
] as const;
