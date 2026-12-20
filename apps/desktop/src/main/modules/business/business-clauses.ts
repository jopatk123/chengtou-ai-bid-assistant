import { draftClauseDeviations } from "./deviation";
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { SourceBlock } from "@chengtou/contracts";
import type { FieldRow } from "../template/template-field-sidecar";
import { formIdentifiers, tenderBlocks } from "./tender-forms";

export const businessHeader =
  "采购包 | 品目号 | 商务条件 | 投标响应 | 是否偏离及说明";
export function extractClauses(blocks: SourceBlock[], lot: string) {
  const flat = (s: string) => s.replace(/\s/gu, "");
  const starts = blocks.filter((b) =>
    /^三、商务要求[（(].*实质性要求/u.test(flat(b.text)),
  );
  if (starts.length !== 1) return;
  const start = blocks.indexOf(starts[0]);
  if (flat(blocks[start + 1]?.text ?? "") !== "包：" + lot) return;
  let heading = "";
  const clauses: { heading: string; text: string }[] = [];
  for (let i = start + 2; i < blocks.length; i++) {
    const b = blocks[i],
      text = b.text.trim();
    if (b.ordinal !== blocks[i - 1].ordinal + 1 || b.kind === "table") return;
    if (/^四、/u.test(flat(text))) return clauses.length ? clauses : undefined;
    if (/^[（(][一二三四五六七八九十]+[）)]/u.test(text)) {
      heading = text;
      continue;
    }
    if (!heading || !text || /^包[:：]/u.test(flat(text))) return;
    if (/^中标人提交单据/u.test(text) && clauses.at(-1)?.text.includes("付款"))
      clauses[clauses.length - 1].text += " " + text;
    else clauses.push({ heading, text });
  }
}

export function isClause(row: FieldRow) {
  return /^biz-(?:answer|deviation|letter)-/u.test(String(row.id));
}
export function isFormCell(row: FieldRow) {
  return String(row.context).startsWith(businessHeader + " · ");
}
export function clauseDraft(row: FieldRow, suggestion?: string | null) {
  const text = String(row.instruction);
  const letter = String(row.id).startsWith("biz-letter-");
  const numbers = (s: string): string[] =>
    s
      .replace(/^【★评审项\d+】|^\d+[.．、]/u, "")
      .replace(/[（(]\d+[）)]/gu, "")
      .replace(/\s/g, "")
      .match(
        /(?:[<>≥≤]|高于|低于)?\d+(?:\.\d+)?(?:%|个月|年|日|秒|小时|个工作日|天|k\/s|h)?/gu,
      ) ?? [];
  const answer = suggestion?.trim();
  const expected = numbers(text);
  const actual = numbers(answer ?? "");
  const valid =
    answer &&
    !/已(?:有|经|获|完成|提交|提供|取得|签署|盖章)|偏离|【|】|完全满足/u.test(
      answer,
    ) &&
    expected.length === actual.length &&
    expected.every((n, i) => n === actual[i]) &&
    (!letter ||
      (["承诺", "设备", "平台", "网络", "运维", "服务期"].every((w) =>
        answer.includes(w),
      ) &&
        /我方(?:将|负责|全面|自行|全部)?承担|由我方(?:负责|全部|自行)?承担/u.test(
          answer,
        ) &&
        !/不承担|不负责|另行收费|部分运维|由采购人承担/u.test(answer)));
  const fallback = letter
    ? "我方承诺，中标后在服务期内承担本项目设备、平台和网络的全部运维工作。"
    : "我方拟按以下条件履约：" +
      text
        .replace(/^\d+[.．、]/u, "")
        .replaceAll("中标人", "我方")
        .replace(/【投标人须在投标文件中提供.*】/u, "");
  return {
    value:
      (valid ? answer : fallback) +
      "【待复核：" +
      (letter ? "确认承诺并签章" : "确认商务响应") +
      "】",
    source: valid ? ("ai" as const) : ("rule" as const),
  };
}

// 材料预览与实际写回使用相同的字段编号，预览不改库。用户已填的样表保持原状。
export function clauseFields(
  db: DatabaseSync,
  templateId: string,
  rows: FieldRow[],
  stamp?: string,
) {
  if (!rows.some((r) => String(r.context).startsWith("采购包 | 品目号 | ")))
    return rows;
  const original = rows.filter((r) => !isClause(r));
  const blocks = tenderBlocks(db, templateId);
  const lot = formIdentifiers(db, blocks);
  if (!lot) return original;
  const base = original.map((r) =>
    String(r.context).startsWith("采购包 | 品目号 | 投标标的 | ")
      ? { ...r, form_lot: lot.lot, form_item: lot.item }
      : r,
  );
  const form = original.filter(isFormCell);
  if (
    !form.length ||
    form.some(
      (r) =>
        r.value_json ||
        r.status === "na" ||
        r.chapter_id !== form[0].chapter_id,
    )
  )
    return base;
  const clauses = extractClauses(blocks, lot.lot);
  if (!clauses || clauses.length > 60) return base;
  const existing = new Map(rows.filter(isClause).map((r) => [r.id, r]));
  const extra: FieldRow[] = [];
  const add = (
    kind: string,
    name: string,
    instruction: string,
    index: number,
  ) => {
    const id =
      "biz-" +
      kind +
      "-" +
      createHash("sha256")
        .update(JSON.stringify([templateId, index, instruction]))
        .digest("hex")
        .slice(0, 16);
    const row: FieldRow = existing.get(id) ?? {
      id,
      template_id: templateId,
      chapter_id: form[0].chapter_id,
      name,
      subject: "投标人",
      fill_by: kind === "deviation" ? "manual" : "ai",
      kind: "text",
      signature: 0,
      required: 1,
      instruction,
      context: name + " · " + instruction,
      status: "pending",
      version: 1,
    };
    if (stamp && !existing.has(id)) {
      db.prepare(
        "INSERT INTO template_field(id,template_id,chapter_id,name,subject,fill_by,kind,signature,required,instruction,context,status,version,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        id,
        templateId,
        row.chapter_id,
        name,
        "投标人",
        row.fill_by,
        "text",
        0,
        1,
        instruction,
        row.context,
        "pending",
        1,
        stamp,
      );
    }
    extra.push({
      ...row,
      instruction,
      form_lot: lot.lot,
      form_item: lot.item,
      form_index: index,
      form_layout: "repeat-header-v1",
    });
  };
  clauses.forEach(({ heading, text }, i) => {
    add("answer", "实质性响应" + (i + 1) + " " + heading, text, i);
    add("deviation", "偏离说明" + (i + 1) + " " + heading, text, i);
  });
  const stars = blocks.filter(
    (b) =>
      /^【★评审项\d+】/u.test(b.text) &&
      [
        "设备",
        "平台",
        "网络",
        "运维",
        "须在投标文件中提供专项承诺函",
        "格式自拟",
      ].every((s) => b.text.includes(s)),
  );
  if (stars.length === 1)
    add("letter", "运维专项承诺函", stars[0].text, clauses.length);
  return [
    ...base.filter((r) => !isFormCell(r)),
    ...draftClauseDeviations(extra),
  ];
}
