import type { PlanFigureMethod } from "@chengtou/contracts";
import {
  buildMessages as assembleMessages,
  citationRule,
  commonWritingRules,
} from "./v1";
import { bodyFormatRule, bodyLimitsRule, bodyRule, tableRule } from "./v2";
import { factRule } from "./v3";

export {
  checkReply,
  examples as baseExamples,
  outputSchema,
  type SectionReply,
  type SectionReplyCheck,
} from "./v3";

export const promptId = "writing.section:v4";

/** 各生成方式对提示词的写法要求；没启用的方式不进入系统提示。 */
const methodRules: Record<PlanFigureMethod, string> = {
  mermaid: "mermaid 写完整的 Mermaid 源码，用分号分隔语句，不加代码围栏。",
  ai_image:
    "ai_image 按主体、构图/视角、场景/环境、光线/质感、风格、细节分段写，用分号分隔，并写明禁止项。",
  html_image: "html_image 写页面内容与布局说明。",
};

/** 配图规则段；v5 在同一段之后追加知识规则。 */
export function figureRule(methods: readonly PlanFigureMethod[]): string {
  return (
    "计划 wantsImage 为 true 时在正文合适的位置写配图块，数量不超过 plan.figureQuota，生成方式只用 plan.figureMethods 里列出的值。" +
    "配图块：先单独一行写「图：图注」，随后「生成：方式」「尺寸：square|wide|tall|panorama」「适应：contain|cover」「提示：提示词」各占一行，顺序不限、不重复，块前块后各留空行；图注同时作为图片说明。" +
    "提示词写在一行内：" +
    methods.map((method) => methodRules[method]).join("") +
    "图注和提示词只描述画面内容，不写编号、文件名、链接或其他标记；不写「资源：」行，不引用已有图片。"
  );
}

/** 系统提示随计划启用的生成方式变化；没有配图计划时与 v3 一样要求不用图片。 */
export function buildSystem(
  figureMethods: readonly PlanFigureMethod[],
): string {
  const planned = figureMethods.length > 0;
  return [
    ...commonWritingRules,
    "只返回一个 JSON 对象，含 format、body、citationIds 和 factIds。format 固定为 markdown。",
    planned ? `${bodyFormatRule}${bodyLimitsRule}。` : bodyRule,
    tableRule,
    ...(planned ? [figureRule(figureMethods)] : []),
    citationRule,
    factRule,
  ].join("\n");
}

export function buildMessages(review: {
  materialJson: string;
  figureMethods: readonly PlanFigureMethod[];
}) {
  return assembleMessages(review, buildSystem(review.figureMethods));
}

export const examples = [
  {
    format: "markdown",
    body: [
      "服务期限为十二个月。",
      "",
      "图：巡检与复核流程",
      "生成：mermaid",
      "尺寸：wide",
      "适应：contain",
      "提示：graph TD; A[巡检]-->B[复核]; B-->C[归档];",
      "",
      "巡检记录由复核人核对后归档。",
    ].join("\n"),
    citationIds: ["source-1", "source-2"],
    factIds: ["fact-1"],
  },
] as const;
