/** 用去空白后的字符偏移定位段内空位，避免 Word 把一句话拆成多个文本节点。 */
export interface ParagraphSlot {
  name: string;
  context: string;
  start: number;
  end: number;
  signature: boolean;
}

export function paragraphSlots(source: string): ParagraphSlot[] {
  const text = source.trim();
  const flat = text.replace(/\s/g, "");
  const labels = [...text.matchAll(/(?:^|\s+)([\u4e00-\u9fff]{2,12})[:：]/g)];
  if (
    labels.length > 1 &&
    labels
      .map((m) => m[0])
      .join("")
      .replace(/\s/g, "") === flat
  ) {
    return labels.map((match, index) => {
      const start = text
        .slice(0, match.index + match[0].length)
        .replace(/\s/g, "").length;
      return {
        name: match[1],
        context: text + " · 第" + (index + 1) + "处",
        start,
        end: start,
        signature: false,
      };
    });
  }
  const pair = /^([^：:]{1,22})[:：](.+)$/.exec(flat);
  if (!pair) return [];
  const [, raw, value] = pair;
  const name = raw.replace(/^[（(]/, "");
  const start = raw.length + 1;
  const slot = {
    name,
    context: text,
    start,
    end: flat.length,
    signature: false,
  };
  if (/^年月日?$/.test(value) && /日期|时间/.test(name)) return [slot];
  const hint = /^[（(](.+)[）)]$/.exec(value)?.[1];
  if (!hint) return [];
  if (/签字|签名|盖章|公章|手印|签章/.test(hint)) {
    const sign = {
      ...slot,
      name: name + "（签章）",
      signature: true,
      end: start,
    };
    if (!hint.includes("全称")) return [sign];
    return [
      { ...slot, end: start },
      { ...sign, context: text + " · 签章" },
    ];
  }
  if (/^(?:由.{1,10}填写|填写.{0,14}|全称|采购人或采购代理机构)$/.test(hint))
    return [slot];
  return [];
}
