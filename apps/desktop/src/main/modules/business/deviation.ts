import type { FieldRow } from "../template/template-field-sidecar";

function metrics(value: string) {
  const normalized = value
    .replace(/【[^】]+】/gu, "")
    .replace(/\s/gu, "")
    .replace(/不低于|不少于|不小于|至少|>=/gu, "≥")
    .replace(/不高于|不多于|不超过|至多|<=/gu, "≤");
  return [
    ...normalized.matchAll(
      /([≥≤<>]?)(\d+(?:\.\d+)?)(个工作日|日历日|个月|小时|分钟|秒|天|日|年|英尺|公里|海里|米|度|台|套|座|次|人|%|万元|元|rpm|dB|MHz|GHz|m\/s|ms|[kMG]?bps|°)/giu,
    ),
  ].map((m) => ({ op: m[1], n: Number(m[2]), unit: m[3], text: m[0] }));
}
export function deviationDraft(
  requirement: string,
  answer: string,
  business = false,
) {
  const pending = (reason: string) => "【待复核：" + reason + "】";
  const text = answer.split("【待")[0].trim();
  if (!text) return pending("缺少响应依据");
  if (
    /无法满足|不能满足|不符合|不承担|(?:我方|我司|我公司|本公司|投标人)(?:将)?拒绝|^拒绝|不予响应|低于要求|无法提供/u.test(
      text,
    )
  )
    return "疑似负偏离" + pending("核对未满足条款");
  const common =
    requirement.replace(/[^\p{Script=Han}]/gu, "").match(/.{2}/gu) ?? [];
  if (business && !common.some((word) => text.includes(word)))
    return pending("核对答复与原文");
  const required = metrics(requirement),
    offered = metrics(text);
  if (required.length) {
    const missing = required.filter(
      (m) => !offered.some((a) => m.text === a.text),
    );
    if (required.length === 1 && offered.length === 1) {
      const [r] = required,
        [a] = offered;
      if (
        a.unit === r.unit &&
        ["≥", "≤"].includes(r.op) &&
        (!a.op || a.op === r.op)
      ) {
        const delta = (a.n - r.n) * (r.op === "≥" ? 1 : -1);
        if (delta !== 0)
          return (
            (delta > 0 ? "拟正偏离" : "疑似负偏离") +
            "（要求" +
            r.text +
            "，响应" +
            a.text +
            "）" +
            pending("核对指标口径")
          );
        if (!a.op) missing.length = 0;
      }
    }
    if (missing.length || required.length !== offered.length)
      return pending(
        "逐项核对" +
          (missing.length ? missing : required)
            .slice(0, 3)
            .map((m) => m.text)
            .join("、"),
      );
    if (
      required.some((r, i) => r.text !== offered[i].text && required.length > 1)
    )
      return pending("核对指标顺序");
  }
  if (
    !business &&
    (!required.length || /须.{0,16}提供|证明材料|检测报告/u.test(requirement))
  )
    return pending("核对功能覆盖及证明材料");
  if (!business && /仅核验|^我方拟(?:检查|核验|测试|核对)/u.test(text))
    return pending("补充实际响应参数");
  return "拟无偏离" + pending(business ? "确认履约范围" : "核对技术参数");
}

// 每次读取均根据当前答复重新起草，不把推断写成人工结论。
export function draftClauseDeviations(rows: FieldRow[]): FieldRow[] {
  return rows.map((row) => {
    if (
      !String(row.id).startsWith("biz-deviation-") ||
      row.status !== "pending" ||
      row.value_json
    )
      return row;
    const answer = rows.find(
      (r) =>
        r.form_index === row.form_index &&
        String(r.id).startsWith("biz-answer-"),
    );
    if (answer?.status !== "filled" || !answer.value_json) return row;
    const draft = deviationDraft(
      String(row.instruction),
      JSON.parse(String(answer.value_json)),
      true,
    );
    return {
      ...row,
      status: "filled",
      value_source: "rule",
      value_json: JSON.stringify(draft),
    };
  });
}
