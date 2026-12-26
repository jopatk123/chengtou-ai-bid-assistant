type Rule = "consortium" | "subcontract" | "greenPrice" | "greenBonus";
export type Evidence = Partial<Record<Rule, { quote: string; file: string }>>;

/** 只摘录明确的项目结论。多个采购包或补遗有不同答案时交给人核对。 */
export function applicabilityEvidence(
  sources: { role: string; name: string; blocks: { text: string }[] }[],
): Evidence {
  const evidence: Evidence = {};
  const conflicts = new Set<Rule>();
  for (const file of sources) {
    if (file.role === "attachment") continue;
    const lines = file.blocks
      .flatMap((b) => b.text.split(/[\n|]/))
      .map((t) => t.trim())
      .filter(Boolean);
    for (const [index, line] of lines.entries()) {
      const green =
        /^(?:采购包\s*\d+[:：]\s*)?优先类节能产品、环境标志产品的?(价格扣除|加分)规则(?:如下)?[:：](.*)$/u.exec(
          line,
        );
      if (green) {
        const rule = green[1] === "加分" ? "greenBonus" : "greenPrice";
        if (/^\s*(?:无|不适用)[。；;]?$/u.test(green[2]))
          evidence[rule] = { file: file.name, quote: line };
        else conflicts.add(rule);
      }
      const next = lines[index + 1] ?? "";
      const joint = /(?:是否接受联合体投标|联合体投标)[:：]\s*$/.test(line);
      if (joint) {
        for (let i = index + 1; i < lines.length; i++) {
          const answer = lines[i];
          if (
            !/^(?:采购包\s*\d+[:：]\s*)?(?:不?接受|允许|是|否)[。；;]?$/.test(
              answer,
            )
          )
            break;
          if (!/不接受|否/.test(answer)) conflicts.add("consortium");
        }
        if (/^(?:采购包\s*\d+[:：]\s*)?(?:不接受|否)[。；;]?$/.test(next))
          evidence.consortium = { file: file.name, quote: line + " " + next };
      }
      if (
        /^(?:采购包\s*\d+[:：]\s*|本项目|本工程|本招标项目)?不接受联合体投标[。；;]?$/.test(
          line,
        )
      )
        evidence.consortium = { file: file.name, quote: line };
      if (/^(?:采购包\s*\d+[:：]\s*|本项目)?接受联合体投标[。；;]?$/.test(line))
        conflicts.add("consortium");
      if (
        /^(?:采购包\s*\d+[:：]\s*|本项目)?(?:不允许|禁止|不得)(?:合同)?分包[。；;]?$/.test(
          line,
        )
      )
        evidence.subcontract = { file: file.name, quote: line };
      if (/^(?:采购包\s*\d+[:：]\s*|本项目)?允许(?:合同)?分包/.test(line))
        conflicts.add("subcontract");
    }
  }
  for (const key of conflicts) delete evidence[key];
  return evidence;
}

export function chapterExemption(title: string, evidence: Evidence) {
  if (/联合体协议/u.test(title)) return evidence.consortium;
  if (/分包意向协议/u.test(title)) return evidence.subcontract;
  if (/优先类节能产品、环境标志产品价格扣除证明材料/u.test(title))
    return evidence.greenPrice;
  if (/优先类节能产品、环境标志产品加分证明材料/u.test(title))
    return evidence.greenBonus;
}
