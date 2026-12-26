import { fieldNameOf, isSignatureField } from "./template-field-naming";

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
        name: fieldNameOf(match[1]),
        context: text + " · 第" + (index + 1) + "处",
        start,
        end: start,
        signature: false,
      };
    });
  }
  const pair = /^([^：:]{1,22})[:：](.+)$/.exec(flat);
  if (!pair) return embeddedPrompts(text, flat);
  const [, raw, value] = pair;
  const rawName = raw.replace(/^[（(]/, "");
  const name = fieldNameOf(rawName);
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
  if (!hint) {
    if (/^(?:[＿_]{2,}|[（(]\s*[)）])$/.test(value)) return [slot];
    return embeddedPrompts(text, flat);
  }
  if (isSignatureField(hint) || isSignatureField(rawName)) {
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
  if (
    /^(?:由.{1,10}填写|填写.{0,14}|全称|采购人或采购代理机构|招标人(?:名称)?)$/.test(
      hint,
    )
  )
    return [slot];
  return [];
}

// 没有冒号标签的句中提示。先锚定真实空位，再由模型结合上下文判断含义。
function embeddedPrompts(text: string, flat: string): ParagraphSlot[] {
  const slots: ParagraphSlot[] = [];
  for (const match of flat.matchAll(
    /[（(](?:由投标人填写|填写[^（）()]{1,26})[）)]/g,
  )) {
    const label =
      /^填写[“"‘]?(项目名称|项目编号|采购编号|招标编号|投标人全称)[”"’]?$/.exec(
        match[0].slice(1, -1),
      );
    const order = slots.length + 1;
    slots.push({
      name: label?.[1] ?? "待识别·第" + order + "处",
      context: text + " · 第" + order + "处",
      signature: false,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  let labelOrder = 0;
  // “（项目编号：  ）”只在冒号后插入，保留括号和编号标签。
  for (const match of flat.matchAll(
    /[（(](项目编号|招标编号|采购编号|项目名称)[:：][）)]/g,
  )) {
    const offset = match.index + match[0].length - 1;
    slots.push({
      name: match[1],
      context: text + " · 第" + ++labelOrder + "个标签空位",
      signature: false,
      start: offset,
      end: offset,
    });
  }
  return slots.sort((a, b) => a.start - b.start);
}
