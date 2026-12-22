import { scoreHeader } from "../outline/score-header";
import {
  containsLabeledSensitiveText,
  deliveryLabels,
  projectInfoLabels,
  findingGroups,
  type WorkingCopy,
  type TenderFinding,
  type FindingGroup,
} from "@chengtou/contracts";

export const allowedLabels: Partial<Record<FindingGroup, readonly string[]>> = {
  项目信息: projectInfoLabels,
  交付服务: deliveryLabels,
  甲方信息: ["采购人", "联系人", "联系电话", "联系方式"],
};
export type Evidence = Pick<
  TenderFinding,
  "location" | "fileId" | "generation" | "ordinal" | "row"
> & {
  id: number;
  text: string;
  cells?: string[];
  header?: ReturnType<typeof scoreHeader>;
  file: number;
};
export function evidenceIndex(copy: WorkingCopy, apiKey: string) {
  const entries: Evidence[] = [];
  let excluded = 0;
  copy.files.forEach((file, i) => {
    for (const block of file.blocks) {
      const rows = block.rows?.length ? block.rows : undefined;
      const header = rows ? scoreHeader(rows) : null;
      const lines = rows?.map((row) => row.join(" | ")) ?? [block.text];
      lines.forEach((line, j) => {
        if (!line.trim()) return;
        const sensitiveColumn =
          rows &&
          j > 0 &&
          rows[j].some((cell, k) =>
            containsLabeledSensitiveText((rows[0][k] ?? "") + "：" + cell),
          );
        if (
          sensitiveColumn ||
          containsLabeledSensitiveText(line) ||
          line.includes(apiKey)
        ) {
          excluded++;
          return;
        }
        const row = rows ? j + 1 : undefined;
        for (let start = 0; start < line.length; start += 4000) {
          entries.push({
            id: entries.length + 1,
            text: line.slice(start, start + 4000),
            file: i + 1,
            fileId: file.id,
            generation: file.generation,
            ordinal: block.ordinal,
            row,
            cells: rows?.[j],
            header,
            location: [
              file.name,
              block.page ? "第 " + block.page + " 页" : null,
              "块 " + block.ordinal,
              row ? "行 " + row : null,
            ]
              .filter(Boolean)
              .join(" · "),
          });
        }
      });
    }
  });
  return { entries, excluded };
}
export function segments(entries: Evidence[], limit = 7800) {
  const parts: Evidence[][] = [];
  let size = 0;
  for (const entry of entries) {
    if (!parts.length || size + entry.text.length > limit) {
      parts.push([]);
      size = 0;
    }
    parts[parts.length - 1].push(entry);
    size += entry.text.length + 50;
  }
  return parts;
}
export function lookup(
  entries: Evidence[],
  query: unknown,
  near: unknown,
  seen: Set<number>,
) {
  const anchor =
    typeof near === "number" && seen.has(near) ? entries[near - 1] : undefined;
  const hits = entries.filter(
    (e) =>
      !seen.has(e.id) &&
      ((typeof query === "string" &&
        query.trim() &&
        e.text.includes(query.trim())) ||
        (anchor && anchor.file === e.file && Math.abs(e.id - anchor.id) <= 6)),
  );
  return segments(hits.slice(0, 16))[0] ?? [];
}
export function checkedFinding(
  raw: unknown,
  seen: Map<number, Evidence>,
): TenderFinding | undefined {
  if (!raw || typeof raw !== "object") return;
  const { id, group, label, quote, action, points } = raw as Record<
    string,
    unknown
  >;
  if (
    typeof id !== "number" ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    typeof group !== "string" ||
    !Object.hasOwn(findingGroups, group) ||
    typeof label !== "string" ||
    !label.trim() ||
    label.length > 100 ||
    typeof quote !== "string" ||
    !quote.trim() ||
    typeof action !== "string" ||
    !action.trim() ||
    action.length > 400
  )
    return;
  const kind = group as FindingGroup;
  if (allowedLabels[kind] && !allowedLabels[kind]?.includes(label.trim()))
    return;
  // 模型偶尔用清单序号代替证据编号。只在本次请求内精确查找唯一长引文。
  let entry = seen.get(id);
  const relocated = !entry?.text.includes(quote.trim());
  if (relocated) {
    if (quote.trim().length < 12) return;
    const matches = [...seen.values()].filter((e) =>
      e.text.includes(quote.trim()),
    );
    if (matches.length !== 1) return;
    entry = matches[0];
  }
  if (!entry) return;
  const { location, fileId, generation, ordinal, row } = entry;
  const finding: TenderFinding = {
    group: kind,
    label: label.trim(),
    quote: quote.trim(),
    action: action.trim(),
    location: relocated ? location + " · 按引文重新定位" : location,
    fileId,
    generation,
    ordinal,
    row,
    status: "待核对",
    ...(relocated ? { keepPending: true } : {}),
  };
  if (
    kind === "否决风险" &&
    !/否决|无效|废标|不予受理|拒绝|不通过|取消.*资格/u.test(finding.quote)
  )
    finding.group = "疑点";
  // 盖章条款不能从惯例补出骑缝章、逐页签章或副本份数等额外义务。
  if (
    (finding.group === "否决风险" ||
      finding.group === "强制要求" ||
      finding.group === "编制要求") &&
    /盖章|公章|签章|签字/u.test(finding.quote) &&
    [
      "正本",
      "副本",
      "骑缝",
      "逐页",
      "每页",
      "封面",
      "封套",
      "签字",
      "法人章",
      "电子章",
    ].some(
      (term) => finding.action.includes(term) && !finding.quote.includes(term),
    )
  )
    finding.action =
      "按引文检查签章，并对照投标文件格式核对签章位置和适用份数。";
  if (kind === "技术评分") {
    const { cells, header } = entry;
    if (
      !cells ||
      (points !== undefined &&
        (typeof points !== "number" || !Number.isFinite(points) || points <= 0))
    )
      return;
    const column = header?.pointsCol ?? -1;
    const numeric = cells.filter((cell) =>
      /^\d+(?:\.\d+)?\s*分?$/u.test(cell.trim()),
    );
    const value =
      column >= 0
        ? cells[column]
        : numeric.length === 1
          ? numeric[0]
          : undefined;
    const name = header
      ? cells[header.nameCol]
      : cells.find((c) => c.trim() === finding.label);
    const criterion =
      header && header.criterionCol >= 0
        ? cells[header.criterionCol]
        : cells.find((c) => c.trim() === finding.quote);
    const verified = Number(value?.trim().replace(/分$/u, ""));
    if (
      !value ||
      !/^\d+(?:\.\d+)?\s*分?$/u.test(value.trim()) ||
      !Number.isFinite(verified) ||
      verified <= 0 ||
      (points !== undefined && verified !== points) ||
      name?.trim() !== finding.label ||
      !criterion?.trim() ||
      (!criterion.includes(finding.quote) &&
        !finding.quote.includes(criterion.trim())) ||
      criterion === name ||
      /商务评分|报价评分|价格分|合计|总计/u.test(finding.label) ||
      (header &&
        header.category >= 0 &&
        /商务|资格|价格|报价/u.test(cells[header.category] ?? ""))
    )
      return;
    finding.points = verified;
    finding.quote = criterion.trim();
  }
  return finding;
}

// 复核必须看到同表数据行，单独的表头会让模型误判为缺项。
export function reviewSegments(entries: Evidence[]) {
  const topics = [
    /无效|否决|废标|不予受理|★/u,
    /期限|工期|预算|截止|日历日|签订之日/u,
    /评分|满分|得.{0,5}分|分值/u,
  ];
  const priority = entries
    .map((entry) => ({
      entry,
      topic: entry.header ? 2 : topics.findIndex((re) => re.test(entry.text)),
    }))
    .filter((row) => row.topic >= 0)
    .sort((a, b) => a.topic - b.topic)
    .map((row) => row.entry);
  return segments(priority);
}

export function findingIdentity(f: TenderFinding) {
  return JSON.stringify([
    f.fileId,
    f.generation,
    f.ordinal,
    f.row,
    f.group,
    allowedLabels[f.group] || f.group === "技术评分" ? f.label : null,
    f.quote.replace(/[。；;]+$/u, ""),
    f.points,
  ]);
}
