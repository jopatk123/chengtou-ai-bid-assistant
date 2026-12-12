import type { SectionWritingContext, WorkingCopy } from "@chengtou/contracts";
import type { SectionSourceExcerpt } from "./section-source-excerpts";

type Evidence = Extract<SectionWritingContext, { status: "ready" }>;
type Result =
  | { status: "ready"; items: SectionSourceExcerpt[]; columns?: string[] }
  | { status: "requirements_incomplete" };
const incomplete = { status: "requirements_incomplete" } as const;
const marker = /^【\s*([★▲]?)\s*评审项\s*([1-9]\d*)\s*】/u;
const heading =
  /^(?:[一二三四五六七八九十]+、|\d+[.、])?技术(?:和|及)?服务要求(?:[（(:：]|$)/u;
const nextSection =
  /^(?:[一二三四五六七八九十]+、|\d+[.、])(?:商务|合同|其他|验收|付款|投标文件格式)|^第[一二三四五六七八九十0-9]+章/u;
const compact = (s: string) => s.replace(/\s+/gu, "");

function sectionNumber(text: string) {
  return /^(\d+(?:\.\d+)*)(?:[.．、]|(?=[\u4e00-\u9fff]))/u.exec(text)?.[1];
}

// 只接受明确、连续的原文区间。跨标段被裁掉的块不能用相邻文字填补。
export function collectResponseRequirements(
  copy: WorkingCopy,
  evidence: Evidence,
): Result {
  const none: Result = { status: "ready", items: [] };
  if (!/(?:响应|偏离|应答)表/u.test(evidence.chapter.title)) return none;
  const scores = evidence.scores.filter(
    (s) =>
      /评审项/u.test(s.criterion) &&
      /(?:逐项|逐条|响应情况)/u.test(s.criterion),
  );
  if (!scores.length) return none;
  const files = copy.files.filter((f) =>
    scores.some(
      (s) => s.source.fileId === f.id && s.source.generation === f.generation,
    ),
  );
  if (files.length !== 1) return incomplete;
  const [file] = files;
  const starts = file.blocks.filter(
    (b) => b.kind !== "table" && heading.test(compact(b.text)),
  );
  if (starts.length !== 1) return incomplete;
  const items: SectionSourceExcerpt[] = [];
  const counts = new Map<string, number>();
  let previous = starts[0].ordinal;
  let current: SectionSourceExcerpt | undefined;
  let end = false;
  let section: string | undefined;
  let intervalLabel = "";
  for (const block of file.blocks.slice(file.blocks.indexOf(starts[0]) + 1)) {
    if (block.ordinal !== previous + 1) return incomplete;
    previous = block.ordinal;
    const text = block.text.trim();
    if (nextSection.test(compact(text))) {
      end = true;
      break;
    }
    const match = marker.exec(text);
    // 多个标记挤在一个段落里时不能确定每行边界。
    if (/【\s*[★▲]?\s*评审项/u.test(text.slice(match?.[0].length ?? 0)))
      return incomplete;
    if (match) {
      const [, group, index] = match;
      if (Number(index) !== (counts.get(group) ?? 0) + 1) return incomplete;
      counts.set(group, Number(index));
      section = sectionNumber(text.slice(match[0].length).trim());
      intervalLabel = match[0] + " · 块 " + block.ordinal;
      current = {
        kind: "technical_requirement",
        source: {
          fileId: file.id,
          generation: file.generation,
          ordinal: block.ordinal,
          label: intervalLabel,
        },
        text,
        truncated: false,
      };
      items.push(current);
    } else if (current) {
      if (block.kind === "table") return incomplete;
      // 评审项内的下级标题属于本项，同级或上级小节不属于上一项。
      const number = sectionNumber(text);
      if (
        (number &&
          (!section || !number.startsWith(section + ".")) &&
          text.length < 60 &&
          !/[。；，]/u.test(text)) ||
        (/^[（(]\d+[)）]/u.test(text) &&
          /[：:]$/u.test(text) &&
          text.length < 36 &&
          !section)
      ) {
        current = undefined;
        continue;
      }
      current.text += "\n" + text;
      current.source.label = intervalLabel + "–" + block.ordinal;
    }
  }
  if (
    !items.length ||
    !end ||
    items.some((item) => !item.text.replace(marker, "").trim())
  )
    return incomplete;
  // 对照评分规则中列明的分组总数，避免漏掉某组最后一项。
  for (const { criterion } of scores) {
    for (const m of compact(criterion).matchAll(
      /([★▲]?)评审项\d+[”"’）)]{0,2}共(\d+)项/gu,
    )) {
      if (counts.get(m[1]) !== Number(m[2])) return incomplete;
    }
  }
  const headers = file.blocks
    .flatMap((b) => b.rows ?? [])
    .filter(
      (row) =>
        row.map(compact).join("|") ===
        "采购包|品目号|技术和服务要求|投标响应|是否偏离及说明",
    );
  return {
    status: "ready",
    items,
    ...(headers.length > 0 && { columns: headers[0].map(compact) }),
  };
}
