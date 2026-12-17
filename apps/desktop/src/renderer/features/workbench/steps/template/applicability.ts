import type { SourceFile } from "../../../../queries/viewModels";

type Rule = "consortium" | "subcontract";
export type Evidence = Partial<Record<Rule, { quote: string; file: string }>>;

/** 只摘录明确的项目结论。多个采购包或补遗有不同答案时交给人核对。 */
export function applicabilityEvidence(
  sources: Pick<SourceFile, "role" | "name" | "blocks">[],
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
        /^(?:采购包\s*\d+[:：]\s*|本项目)?不接受联合体投标[。；;]?$/.test(line)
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
