import { constructionCredentials } from "./construction-credentials";
import { libraryPath } from "../library/library-location";
import { loadCredentialLibrary } from "./credential-resolver";
import {
  readLockedCopy,
  tenderKindFromDatabase,
} from "../analysis/tender-kind";
import type { DatabaseSync } from "node:sqlite";
import {
  formatFen,
  pendingMarker,
  type BusinessDraftSnapshot,
  type DraftExportChapter,
} from "@chengtou/contracts";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";
import { readTenderAuthorities } from "./business-authorities";

import { priceCells } from "./item-prices";
import { totalField } from "./pricing-fields";
import { formIdentifiers, formValue, tenderBlocks } from "./tender-forms";
import { deviationDraft } from "./deviation";

type Fields = BusinessDraftSnapshot["fields"];
function fieldText(row: Fields[number]) {
  if (row.status !== "filled" || !row.value_json) return "";
  let v: unknown;
  try {
    v = JSON.parse(String(row.value_json));
  } catch {
    return "";
  }
  return typeof v === "string" ? v.trim() : "";
}
function money(text: string) {
  const raw = text.replace(/[￥¥元\s]/gu, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/u.test(raw)) return;
  const [whole, part = ""] = raw.replaceAll(",", "").split(".");
  return Number(whole + part.padEnd(2, "0"));
}
export function reviewPrices(
  fields: Fields,
  fen: number,
  cn: string,
  prices: { context: string; name: string; value?: string }[],
) {
  const issues = new Set<string>();
  for (const f of fields) {
    const text = fieldText(f);
    if (!text) continue;
    const type = totalField(f);
    const line = prices.find((p) => p.context === f.context);
    if (type === "cn" && text.replace(/\s/gu, "").replace(/。$/u, "") !== cn)
      issues.add("开标一览表大写金额与确认报价不一致，应为" + cn);
    if (
      (type === "amount" || f.name === "分项报价合计（元）") &&
      money(text) !== fen
    )
      issues.add(
        String(f.name) + "与确认总价不一致，应为" + formatFen(fen) + "元",
      );
    if (
      line?.value &&
      line.name !== "合计" &&
      money(text) !== money(line.value)
    )
      issues.add(
        "分项报价「" +
          line.name +
          "」与确认报价不一致，应为" +
          line.value +
          "元",
      );
  }
  return [...issues];
}
export function deviationConflict(
  req: string,
  answer: string,
  conclusion: string,
) {
  if (!answer || !conclusion || pendingMarker.test(conclusion)) return false;
  return (
    /无偏离|正偏离|完全响应/u.test(conclusion) &&
    deviationDraft(req, answer).startsWith("疑似负偏离")
  );
}
export function crossReview(
  db: DatabaseSync,
  id: string,
  fields: Fields,
  chapters: DraftExportChapter[],
) {
  const issues = new Set<string>();
  const construction = tenderKindFromDatabase(db) === "construction";
  if (construction) {
    const assets = loadCredentialLibrary(libraryPath()).assets;
    const files = readLockedCopy(db)?.files ?? [];
    for (const file of files)
      for (const issue of constructionCredentials(
        file.blocks,
        fields,
        assets,
        fieldText,
      ))
        issues.add(issue);
  }
  const authorities = readTenderAuthorities(db);
  const names = construction
    ? ["项目名称", "项目编号", "投标人"]
    : ["项目名称", "项目编号", "投标人", "所投采购包"];
  for (const name of names) {
    const values = new Set(
      fields
        .filter(
          (f) =>
            !f.signature &&
            (f.name === name ||
              (name === "投标人" &&
                /^投标人(?:名称|全称)$/u.test(String(f.name)))),
        )
        .map(fieldText)
        .filter(Boolean)
        .map((t) => t.replace(/\s/gu, "").replace(/。$/u, "")),
    );
    for (const e of authorities)
      if (e.label === name)
        values.add(e.value.replace(/\s/gu, "").replace(/。$/u, ""));
    if (values.size > 1)
      issues.add(
        name +
          "前后不一致，请核对招标信息、封面及各表单（" +
          [...values].join(" / ") +
          "）",
      );
  }
  const summary = db
    .prepare(
      "SELECT confirmed_by_user,total_amount_fen,total_amount_cn FROM pricing_summary LIMIT 1",
    )
    .get();
  const blocks = tenderBlocks(db, id);
  const form = formIdentifiers(db, blocks);
  if (summary?.confirmed_by_user === 1) {
    const fen = Number(summary.total_amount_fen);
    const prices = priceCells(db, id, fen);
    for (const issue of reviewPrices(
      fields,
      fen,
      String(summary.total_amount_cn),
      prices ?? [],
    ))
      issues.add(issue);
    if (prices?.some((p) => !p.value))
      issues.add("分项报价无法逐项对应确认报价，请核对项目、数量及合计。");
    const budget = singleBudget(blocks, form?.name);
    if (budget != null && fen > budget)
      issues.add(
        "确认报价超过采购预算 " + formatFen(budget) + " 元，请核对报价。",
      );
  } else if (
    fields.some((f) => totalField(f) && f.status !== "na" && fieldText(f))
  )
    issues.add("投标总价已填写，但报价区尚未确认，请核对后确认报价。");
  for (const f of fields) {
    const actual = fieldText(f);
    const expected = formValue(form, String(f.context));
    if (
      !construction &&
      actual &&
      expected &&
      (f.name === "投标保证金"
        ? money(actual) !== money(expected)
        : actual !== expected)
    )
      issues.add(
        String(f.name) + "与采购包信息不一致，请核对「" + expected + "」。",
      );
    if (String(f.id).startsWith("biz-answer-")) {
      const dev = fields.find(
        (d) =>
          d.form_index === f.form_index &&
          String(d.id).startsWith("biz-deviation-"),
      );
      if (f.status === "na" || dev?.status === "na")
        issues.add(
          "商务实质性条款第" +
            (Number(f.form_index) + 1) +
            "项标记为不适用，请复核原文并逐条响应。",
        );
      else if (
        dev &&
        deviationConflict(String(f.instruction), actual, fieldText(dev))
      )
        issues.add(
          "商务条件第" +
            (Number(f.form_index) + 1) +
            "项的答复与偏离结论矛盾。",
        );
    }
  }
  for (const c of chapters) {
    if (
      construction ||
      c.status !== "ready" ||
      !c.contentHtml?.includes("技术和服务要求")
    )
      continue;
    for (const b of sectionPreviewBlocks(c.contentHtml)) {
      if (b.kind !== "table") continue;
      const index = (key: string) => b.headings.indexOf(key);
      if (index("技术和服务要求") < 0 || index("投标响应") < 0) continue;
      const mismatches: number[] = [];
      for (const [i, row] of b.rows.entries()) {
        const requirement = row[index("技术和服务要求")] ?? "";
        if (
          deviationConflict(
            requirement,
            row[index("投标响应")],
            row[index("是否偏离及说明")],
          )
        )
          issues.add("技术响应第" + (i + 1) + "行答复与偏离结论矛盾。");
        if (
          [
            ["采购包", form?.lot],
            ["品目号", form?.item],
          ].some(
            ([k, v]) =>
              v &&
              !pendingMarker.test(v) &&
              index(k!) >= 0 &&
              row[index(k!)] !== v,
          )
        )
          mismatches.push(i + 1);
        if (
          /须.{0,16}提供专项承诺函/u.test(requirement) &&
          ["设备", "平台", "网络", "运维"].every((s) => requirement.includes(s))
        ) {
          const letter = fields.find((f) =>
            String(f.id).startsWith("biz-letter-"),
          );
          if (
            !letter ||
            !["承担", "设备", "平台", "网络", "运维"].every((s) =>
              fieldText(letter).includes(s),
            ) ||
            /不承担|不负责/u.test(fieldText(letter))
          )
            issues.add(
              "★技术响应第" +
                (i + 1) +
                "行缺少完整的设备、平台和网络运维专项承诺，请核对承诺范围。",
            );
        }
      }
      if (mismatches.length)
        issues.add(
          "技术响应与商务采购包或品目号不一致，涉及第 " +
            mismatches.join("、") +
            " 行。",
        );
    }
  }
  return [...issues];
}
function singleBudget(blocks: ReturnType<typeof tenderBlocks>, name?: string) {
  if (!name) return;
  const budgets = blocks.flatMap(({ rows }) => {
    if (
      !rows ||
      rows.length !== 2 ||
      rows[1][rows[0].indexOf("标的名称")] !== name
    )
      return [];
    const i = rows[0].findIndex(
      (h) => h.replace(/\s/gu, "").replace(/。$/u, "") === "预算金额（元）",
    );
    return i < 0 ? [] : [money(rows[1][i] ?? "")];
  });
  if (budgets.length === 1) return budgets[0];
}
