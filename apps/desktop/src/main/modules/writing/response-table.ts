import { deviationDraft } from "../business/deviation";
import {
  checks,
  type ResponseCheck,
} from "../../../../../../packages/prompts/src/writing.response/v3";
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

export function responseTokenBudget(data: SectionModelMaterialData) {
  const rows = data.excerpts.filter(
    (e) => e.kind === "technical_requirement",
  ).length;
  return Math.min(16_000, 4096 + 240 * rows + 64 * data.facts.length);
}

const reviewText: Record<ResponseCheck, string> = {
  original: "核对证明原件",
  scope: "核对覆盖范围",
  acceptance: "补验收记录",
  signature: "核对签章",
  schedule: "确认人员安排",
  terms: "确认承诺内容",
};

// 材料全文保留，避免摘要抹去“未实测”等限定。拟议事项只能来自企业自身明确写出的计划。
function responseDraft(
  requirement: string,
  fact: SectionModelMaterialData["facts"][number],
  check: ResponseCheck,
) {
  // 登记清单只说明有哪些文件，不能证明未要求该类文件的性能条款。
  if (fact.value.includes("【待复核：核对原件】")) {
    const type = fact.label.split(" · ")[0];
    const kind = type.includes("专利")
      ? "专利"
      : type.includes("著作权")
        ? "著作权"
        : type;
    if (
      !kind ||
      !requirement.replace(/\s+/gu, "").includes(kind.replace(/\s+/gu, ""))
    )
      return;
    check = "original";
  }
  const proposed =
    /^(?:【待复核】（模拟）)?(?:拟于|拟安排|拟提供|计划于|计划安排|计划提供|我方拟)/u.test(
      fact.value,
    );
  const lead = proposed ? "拟议安排" : "依据";
  const text = fact.value
    .replace(/^【待复核】（模拟）/u, "（模拟）")
    .replace(/；【待复核：核对原件】$/u, "");
  const registered = fact.label.split(" · ").slice(1).join(" · ");
  if (
    registered &&
    text.replace(/^（模拟）/u, "") === "登记名称：" + registered
  )
    return (
      (text.startsWith("（模拟）") ? "（模拟）" : "") +
      "登记材料「" +
      fact.label +
      "」【待复核：" +
      reviewText[check] +
      "】"
    );
  return (
    lead +
    "「" +
    fact.label +
    "」：" +
    text +
    "【待复核：" +
    reviewText[check] +
    "】"
  );
}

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
    Object.keys(value).some((key) => key !== "matches" && key !== "plans")
  )
    return;
  const requirements = data.excerpts.filter(
    (e) => e.kind === "technical_requirement",
  );
  if (!requirements.length || value.matches.length > requirements.length)
    return;
  const ids = new Set(requirements.map((r) => r.id));
  const plans = new Map<string, string>();
  if ("plans" in value) {
    if (!Array.isArray(value.plans) || value.plans.length > requirements.length)
      return;
    for (const plan of value.plans) {
      if (
        !plan ||
        Object.keys(plan).length !== 2 ||
        !ids.has(plan.sourceId) ||
        plans.has(plan.sourceId) ||
        typeof plan.action !== "string"
      )
        return;
      const action = plan.action.trim().replace(/^(?:我方)?拟/u, "");
      plans.set(plan.sourceId, action);
    }
  }
  const facts = new Map(
    data.facts
      .filter((f) => !["采购包", "品目号"].includes(f.label))
      .map((f) => [f.id, f]),
  );
  const matches = new Map<string, { factId: string; check: ResponseCheck }>();
  for (const row of value.matches) {
    if (
      !row ||
      Object.keys(row).length !== 3 ||
      !checks.includes(row.check) ||
      !ids.delete(row.sourceId) ||
      !facts.has(row.factId)
    )
      return;
    matches.set(row.sourceId, row);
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
    if (!entries.length)
      return data.identifiers?.[label === "采购包" ? 0 : 1] || "【待填写】";
    if (entries.length !== 1) return "【待填写】";
    used.add(entries[0].id);
    return entries[0].value;
  }
  const prefix = form ? [identifier("采购包"), identifier("品目号")] : [];
  for (const item of requirements) {
    const match = matches.get(item.id);
    const fact = match && facts.get(match.factId);
    const draft =
      fact && match ? responseDraft(item.text, fact, match.check) : undefined;
    if (fact && draft) used.add(fact.id);
    const action = plans.get(item.id);
    const numbers = new Set(
      item.text.replace(/^【[^】]*】/u, "").match(/\d+(?:\.\d+)?/gu),
    );
    const proposal =
      action &&
      action.length <= 160 &&
      !/已(?:经|有|提供|完成|具备|取得|通过|满足|达到|获|提交)|现有|具备|拥有|偏离|满足要求|完全符合|缺少|未提供|暂无|【|】|[\r\n]/u.test(
        action
          .replace(/^(选配|配置|部署)具备/u, "$1")
          .replace(/委托具备(?:相应)?资质(?:的)?机构/gu, "委托机构"),
      ) &&
      (action.match(/\d+(?:\.\d+)?/gu) ?? []).every((n) => numbers.has(n))
        ? "我方拟" + action.replace(/。$/u, "") + "。【待复核：确认实施方案】"
        : undefined;
    const answer = [proposal, draft].filter(Boolean).join(" ");
    lines.push(
      row([
        ...prefix,
        item.text,
        answer || "【待填写】",
        proposal ? deviationDraft(item.text, proposal) : "【待复核】",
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
