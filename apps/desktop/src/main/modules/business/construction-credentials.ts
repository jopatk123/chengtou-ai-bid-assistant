import type { BusinessDraftSnapshot, SourceBlock } from "@chengtou/contracts";

const grades: Record<string, string> = {
  一: "壹",
  二: "贰",
  三: "叁",
  壹: "壹",
  贰: "贰",
  叁: "叁",
  特: "特",
};
function grade(value: string) {
  const match = /建筑工程施工总承包([一二三壹贰叁特])级/u.exec(
    value.replace(/\s/gu, ""),
  );
  return match && grades[match[1]];
}

export function qualificationConflict(declared: string, files: string[]) {
  const expected = grade(declared);
  if (!expected) return;
  const other = files.find((file) => grade(file) && grade(file) !== expected);
  if (other)
    return `建筑工程施工总承包申报为${expected}级，附件文件名「${other}」标为${grade(other)}级，请核对原件并选择一致的证书。`;
}

function strings(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (Array.isArray(data))
      return data.filter((v): v is string => typeof v === "string");
  } catch {
    return [];
  }
  return [];
}

type Fields = BusinessDraftSnapshot["fields"];
export function constructionCredentials(
  blocks: SourceBlock[],
  fields: Fields,
  assets: { id: string; name: string }[],
  value: (f: Fields[number]) => string,
) {
  const issues = new Set<string>();
  const get = (name: string) =>
    fields.find((f) => f.name === name && !f.signature && f.status !== "na");
  const level = get("资质等级");
  const clauses = blocks.flatMap((b, i) => {
    if (!/项目负责人|投标人须具备/u.test(b.text.replace(/\s/gu, ""))) return [];
    let text = b.text;
    for (
      let j = i + 1;
      j < i + 5 && blocks[j]?.ordinal === b.ordinal + j - i;
      j++
    )
      text += blocks[j].text;
    return [text.replace(/\s/gu, "")];
  });
  const company = clauses.map(
    (t) => /投标人须具备[^。；]{1,130}/u.exec(t)?.[0] ?? "",
  );
  const minimum = company
    .map((t) => /不低于([一二三壹贰叁特])级建筑工程施工总承包/u.exec(t)?.[1])
    .find(Boolean);
  if (minimum) {
    const declared = level && grade(value(level));
    if (!declared)
      issues.add(
        "请核对建筑工程施工总承包资质等级，原文要求不低于" + minimum + "级。",
      );
    else if ("特壹贰叁".indexOf(declared) > "特壹贰叁".indexOf(grades[minimum]))
      issues.add(
        "申报的建筑工程施工总承包" +
          declared +
          "级低于招标要求的" +
          minimum +
          "级。",
      );
    const proof = get("资质证书");
    if (
      !proof ||
      (!strings(proof.image_ids_json).length &&
        !String(proof.unresolved_reason).startsWith("建筑工程施工总承包申报"))
    )
      issues.add("请附建筑工程施工总承包资质证书。");
  }
  if (company.some((c) => c.includes("施工企业安全生产许可证"))) {
    const license = fields.find(
      (f) => f.name === "安全生产许可证" && f.kind === "attachment",
    );
    if (
      !license ||
      license.status !== "filled" ||
      !strings(license.image_ids_json).length
    )
      issues.add("缺少施工企业安全生产许可证附件，请核对有效期并附证明图片。");
  }
  if (level) {
    for (const field of fields.filter(
      (f) => f.name === "资质证书" && f.status !== "na",
    )) {
      if (
        field.status === "unresolved" &&
        String(field.unresolved_reason).startsWith("建筑工程施工总承包申报")
      )
        issues.add(String(field.unresolved_reason));
      if (field.status === "filled") {
        const ids = strings(field.image_ids_json);
        const conflict = qualificationConflict(
          value(level),
          assets.filter((a) => ids.includes(a.id)).map((a) => a.name),
        );
        if (conflict) issues.add(conflict);
      }
    }
  }
  // 仅检查项目负责人条款，不能从专职安全员或其他岗位借用证书。
  const clause = clauses.map(
    (t) => /项目负责人(?:（[^）]*）)?须具备[^。；]{1,160}/u.exec(t)?.[0] ?? "",
  );
  const manager = get("项目负责人");
  const name = manager && value(manager);
  const reg = get("一级建造师注册编号");
  if (clause.some((c) => /[壹一]级建筑工程专业注册建造师/u.test(c))) {
    if (!name) issues.add("请填写项目负责人，核对一级建筑工程注册建造师资格。");
    if (!reg || !value(reg))
      issues.add(
        "项目负责人缺少一级建造师注册编号，请核对建筑工程专业注册证书。",
      );
  }
  if (clause.some((c) => /安全生产考核合格证书[（(]?B证/iu.test(c))) {
    const proofs =
      name &&
      fields.filter(
        (f) =>
          f.person_proofs &&
          f.status === "filled" &&
          [name + "（项目经理）", name + "（项目负责人）"].includes(
            String(f.name),
          ),
      );
    const labels = proofs
      ? proofs.flatMap((f) => strings(f.person_proofs))
      : [];
    if (
      !labels.some((label) =>
        /B证|安考B|安全生产考核合格证书[（(]?B/iu.test(String(label)),
      )
    )
      issues.add(
        `未匹配项目负责人${name || ""}的安全生产考核合格证书（B证），请在人员证书中关联本人证明图片。`,
      );
  }
  return [...issues];
}
