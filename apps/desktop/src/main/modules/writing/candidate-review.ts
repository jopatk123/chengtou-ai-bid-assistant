import {
  countSectionText,
  type SectionModelMaterialData,
} from "@chengtou/contracts";
import {
  sectionPreviewBlocks,
  sectionPreviewParagraphs,
} from "../../infra/content/section-html-blocks";
import type { ModelCandidateBody } from "./section-model-runs";

// 引用只能证明取材来源，不能证明评分要求已经满足。
export function candidateWarnings(
  body: Pick<ModelCandidateBody, "html" | "citations">,
  data: Pick<SectionModelMaterialData, "criteria" | "plan" | "responseColumns">,
) {
  const paragraphs = sectionPreviewParagraphs(sectionPreviewBlocks(body.html));
  const reasons: string[] = [];
  if (/待填|待补|待核|待确认|待定|_{3,}|[Xx]{3,}/u.test(paragraphs.join("\n")))
    reasons.push("含待填或待核内容");
  if (data.responseColumns) reasons.push("逐项核对响应表");
  else {
    const words = countSectionText(paragraphs);
    const target = data.plan.targetWords;
    if (words < target * 0.7 || words > target * 1.3)
      reasons.push(`篇幅偏差超过 30%（${words}/${target} 字）`);
  }
  const cited = new Set(body.citations.map((c) => c.id));
  for (const score of data.criteria)
    if (!cited.has(score.sourceId))
      reasons.push("未引用评分依据「" + score.name + "」");
  return reasons;
}
