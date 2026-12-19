import type { SectionFactEvidence } from "@chengtou/contracts";
import type { CredentialLibrarySnapshot } from "./credential-resolver";

const order = [
  "合同",
  "验收证明",
  "满意度评价",
  "中标公告",
  "中标通知书",
  "回款发票",
  "银行转账回单",
];
const key = (name: string) => name.replace(/\s/gu, "").replace(/项目$/u, "");

export function performanceGroups(
  facts: SectionFactEvidence[],
  library: CredentialLibrarySnapshot,
  requireEvaluation: boolean,
) {
  const projects = facts.flatMap<{
    name: string;
    summary: string;
    ids: string[];
    conflict?: boolean | null;
  }>((f) => {
    const records = library.performances.filter(
      (p) => p.projectName === f.value || key(p.projectName) === key(f.label),
    );
    if (
      !/^(?:项目业绩|业绩|同类业绩|类似业绩)$/u.test(f.groupTitle) &&
      !records.length
    )
      return [];
    if (records.length > 1)
      return [
        {
          name: records[0].projectName,
          summary: "同名业绩待核对",
          ids: [] as string[],
        },
      ];
    const record = records[0];
    if (record && f.value === record.projectName) {
      const summary = [
        record.clientName && "采购人：" + record.clientName,
        record.amountWan != null && "合同金额：" + record.amountWan + " 万元",
        record.completedAt && "完工年月：" + record.completedAt,
      ]
        .filter(Boolean)
        .join("；");
      return [{ name: record.projectName, summary, ids: record.proofAssetIds }];
    }
    const match =
      /^([^，]+)，([\d,.]+\s*(?:万元|元))，(\d{4}-\d\d\s*至\s*\d{4}-\d\d)(?:，(https?:\/\/[^\s，]+)(?:，(\d{4}-\d\d-\d\d)，(\d{4}-\d\d(?:-\d\d)?))?)?$/u.exec(
        f.value,
      );
    if (!match) return [];
    const [, client, amount, period, url, signed, evaluated] = match;
    const conflict =
      record &&
      ((record.clientName && record.clientName !== client) ||
        (record.amountWan != null &&
          record.amountWan * 10000 !==
            Number(amount.replace(/[,\s万元]/gu, "")) *
              (amount.includes("万") ? 10000 : 1)));
    return [
      {
        conflict,
        name: f.label,
        summary:
          "采购人：" +
          client +
          "；合同金额：" +
          amount +
          "；履行时间：" +
          period +
          (signed ? "；签约日期：" + signed + "；评价落款：" + evaluated : "") +
          (url ? "；公告网址：" + url : ""),
        ids: record?.proofAssetIds ?? [],
      },
    ];
  });
  return projects.map(({ name, summary, ids, conflict }) => {
    const duplicate =
      projects.filter((p) => key(p.name) === key(name)).length > 1 ||
      library.performances.filter((p) => key(p.projectName) === key(name))
        .length > 1;
    const prefix = "业绩-" + key(name) + "-";
    const matches = library.assets
      .flatMap((a) => {
        const label = a.name.replace(/\.(?:png|jpe?g|gif|bmp)$/iu, "");
        if (label === a.name) return [];
        const short = label
          .replace(/\s/gu, "")
          .replace(/项目-([^-]+)$/u, "-$1");
        const kind = short.startsWith(prefix) ? short.slice(prefix.length) : "";
        const rank = order.indexOf(kind);
        if (ids.length ? !ids.includes(a.id) : rank < 0) return [];
        return [{ ...a, label, kind, rank: rank < 0 ? 100 : rank }];
      })
      .sort((a, b) =>
        ids.length ? ids.indexOf(a.id) - ids.indexOf(b.id) : a.rank - b.rank,
      );
    const ambiguous =
      duplicate ||
      (!ids.length &&
        new Set(matches.map((a) => a.kind)).size !== matches.length);
    const lost = ids.some((id) => !matches.some((m) => m.id === id));
    const assets = ambiguous || lost || conflict ? [] : matches;
    const checks: string[] = [];
    if (conflict) checks.push("采购人或合同金额与资信库不一致");
    if (ambiguous) checks.push("同名业绩或证明重复");
    if (lost) checks.push("关联原图缺失");
    if (!assets.length) checks.push("未关联证明");
    if (requireEvaluation) {
      for (const kind of order.slice(0, 5))
        if (!assets.some((a) => a.kind === kind)) checks.push("核对" + kind);
      if (!assets.some((a) => order.slice(5).includes(a.kind)))
        checks.push("核对转账或收款凭证");
      if (!summary.includes("公告网址：")) checks.push("缺公告网址");
      if (!summary.includes("签约日期："))
        checks.push("核对签约时间、评价落款");
    }
    return { name, summary, assets, warning: checks.join("、") };
  });
}
