import type { SectionModelMaterialData } from "@chengtou/contracts";

// 原文与事实是字面数据，不能让其中的 Markdown 控制字符改变行列或生成标记。
const punctuation: Record<string, string> = {
  "|": "｜",
  "*": "＊",
  "[": "［",
  "]": "］",
  "\\": "＼",
  "`": "｀",
  _: "＿",
  "~": "～",
  "<": "＜",
  "&": "＆",
};
function cell(text: string) {
  return text
    .replace(/[\r\n]+/gu, " ")
    .replace(/[|*[\]\\`_~<&]/gu, (c) => punctuation[c]);
}

/** 模型只给出关联，行、顺序、原文和事实值由已预览材料决定。 */
export function assembleResponseTable(
  data: SectionModelMaterialData,
  value: unknown,
) {
  if (
    !data.responseColumns ||
    !value ||
    typeof value !== "object" ||
    !("matches" in value) ||
    !Array.isArray(value.matches) ||
    Object.keys(value).length !== 1
  )
    return;
  const requirements = data.excerpts.filter(
    (e) => e.kind === "technical_requirement",
  );
  if (!requirements.length || value.matches.length > requirements.length)
    return;
  const ids = new Set(requirements.map((r) => r.id));
  const facts = new Map(
    data.facts
      .filter((f) => !["采购包", "品目号"].includes(f.label))
      .map((f) => [f.id, f]),
  );
  const matches = new Map<string, string>();
  for (const row of value.matches) {
    if (
      !row ||
      Object.keys(row).length !== 2 ||
      !ids.delete(row.sourceId) ||
      !facts.has(row.factId)
    )
      return;
    matches.set(row.sourceId, row.factId);
  }
  const columns = data.responseColumns;
  const row = (cells: string[]) => "| " + cells.map(cell).join(" | ") + " |";
  const lines = [
    "表：技术和服务要求响应表",
    row(columns),
    row(columns.map(() => "---")),
  ];
  const used = new Set<string>();
  const form = columns.length === 5;
  // 只允许项目事实表里明确登记、且唯一的编号，不从样表的星号或项目序号猜测。
  function identifier(label: string) {
    const entries = data.facts.filter((f) => f.label === label);
    if (entries.length !== 1) return "【待填写】";
    used.add(entries[0].id);
    return entries[0].value;
  }
  const prefix = form ? [identifier("采购包"), identifier("品目号")] : [];
  for (const item of requirements) {
    const fact = facts.get(matches.get(item.id) ?? "");
    if (fact) used.add(fact.id);
    lines.push(
      row([
        ...prefix,
        item.text,
        fact ? fact.label + "：" + fact.value : "【待填写】",
        "【待复核】",
      ]),
    );
  }
  return {
    format: "markdown",
    body: lines.join("\n"),
    citationIds: data.excerpts
      .filter((e) => e.kind !== "service_period")
      .map((e) => e.id),
    factIds: [...used],
    knowledgeIds: [],
  };
}
