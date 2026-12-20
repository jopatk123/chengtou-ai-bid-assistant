import type { FinalChange, SectionFactEvidence } from "@chengtou/contracts";
import type { ReviewBody } from "./final-repairs";
export function fillProposal(
  body: ReviewBody,
  line: number,
  fill: string,
): FinalChange | undefined {
  const before = body.lines[line];
  if (
    !before ||
    !Number.isInteger(line) ||
    before.trim().startsWith("|") ||
    before.split("【待填写】").length !== 2 ||
    typeof fill !== "string" ||
    !fill.trim() ||
    fill.length > 350 ||
    /[\d\n\r<>【】|*#[\]]|已经|现有|我方承诺|保证|承诺|已取得|已通过|具备资质|待核实|待填写/u.test(
      fill,
    ) ||
    /【待填写】(?:个工作日|小时|人|天|个月|分钟)|人数|电话【待填写】|具体人员名单|车牌|证件|身份证|证书|金额|合同价|签章|签字|电话|地址|联系人|日期|姓名|报价|数量/u.test(
      before,
    )
  )
    return;
  const proposal = fill.trim().replace(/[。；]$/u, "");
  if (!proposal) return;
  const join =
    before.includes("清单【待填写】") &&
    !/^(?:包括|包含|为|如下|由|拟|应|按|见|以|列)/u.test(proposal)
      ? "包括"
      : "";
  const after = before.replace(
    "【待填写】",
    () => join + proposal + "【待复核：确认补写方案】",
  );
  return {
    chapterId: body.chapterId,
    title: body.title,
    line,
    before,
    after,
    reason: "按评分要求补写实施方案",
    origin: "ai",
  };
}
export function vehicleChanges(
  b: ReviewBody,
  facts: SectionFactEvidence[],
): FinalChange[] {
  if (!b.title.includes("保障车辆")) return [];
  const text = b.lines.join("\n");
  const remaining = facts.filter(
    (f) => !text.includes(f.label.split(" · ")[1]),
  );
  const slots = b.lines.flatMap((line, i) =>
    /^\d+\.\s*(?:\*\*)?保障车辆\d+台(?:\*\*)?：【待填写：车辆类型、车牌号、自有或租赁情况】$/u.test(
      line,
    )
      ? [i]
      : [],
  );
  if (
    remaining.length !== slots.length ||
    new Set(facts.map((f) => f.label.split(" · ")[1])).size !== facts.length
  )
    return [];
  return slots.map((line, i) => ({
    chapterId: b.chapterId,
    title: b.title,
    line,
    before: b.lines[line],
    after:
      b.lines[line].split(".")[0] +
      ". " +
      remaining[i].value +
      "。【待核实：核对车辆产权或租赁证明】",
    reason: "已确认项目事实 · " + remaining[i].label,
    origin: "fact",
  }));
}

export function labelledChanges(
  b: ReviewBody,
  facts: SectionFactEvidence[],
): FinalChange[] {
  return b.lines.flatMap((before, line) => {
    const hit = /^([^：:【|]{2,36})[：:]\s*【待填写】[。；]?$/u.exec(before);
    if (!hit) return [];
    const label = hit[1].trim();
    const found = facts.filter((f) => f.label === label);
    if (
      found.length !== 1 ||
      /[\r\n【】|<>]/u.test(found[0].value) ||
      /签章|签名|报价|投标价|偏离|承诺/u.test(label)
    )
      return [];
    return [
      {
        chapterId: b.chapterId,
        title: b.title,
        line,
        before,
        after: before.replace("【待填写】", () => found[0].value),
        origin: "fact",
        reason: "已确认项目事实 · " + label,
      },
    ];
  });
}
