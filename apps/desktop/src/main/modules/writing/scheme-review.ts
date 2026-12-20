import type { FinalChange } from "@chengtou/contracts";
import type { ReviewBody } from "./final-repairs";

const marker = "【待复核：确认评分补强】";
export function confirmationChanges(b: ReviewBody): FinalChange[] {
  return b.lines.flatMap((before, line) => {
    const after = before.replace(/【待复核：确认(?:补写方案|评分补强)】/gu, "");
    if (!after.trim() || before === after || before.trim().startsWith("|"))
      return [];
    return [
      {
        chapterId: b.chapterId,
        title: b.title,
        line,
        before,
        after,
        reason: "已阅读并认可本行补写方案",
        origin: "confirm",
      },
    ];
  });
}

export function canExpand(text: string) {
  return (
    text.length >= 15 &&
    /[。！？]$/u.test(text) &&
    !/[【】|<>]|^\s*(?:#|!|>|\x60)|证书|身份证|签章|报价|车牌|联系人|电话/u.test(
      text,
    )
  );
}
export function expandProposal(
  b: ReviewBody,
  line: number,
  extra: string,
): FinalChange | undefined {
  const before = b.lines[line];
  if (
    !Number.isInteger(line) ||
    !before ||
    !canExpand(before) ||
    typeof extra !== "string" ||
    extra.trim().length < 15 ||
    extra.length > 280 ||
    /[\d\n\r<>【】|*#[\]]|[一二三四五六七八九十百两]+(?:小时|分钟|日内|人|天|台|次)|承诺|保证|已取得|已通过|现有|已完成|证书|证件|姓名|电话|合同价|报价|待填|待核|待复核/u.test(
      extra,
    )
  )
    return;
  const sentence = extra.trim().replace(/[；。]?$/u, "。");
  if (
    b.lines.some((l) => l.includes(sentence.slice(0, 14))) ||
    b.lines.some((l) => l.includes(marker))
  )
    return;
  return {
    chapterId: b.chapterId,
    title: b.title,
    line,
    before,
    after: before + sentence + marker,
    origin: "expand",
    reason: "补充实施步骤与检查方法",
  };
}
