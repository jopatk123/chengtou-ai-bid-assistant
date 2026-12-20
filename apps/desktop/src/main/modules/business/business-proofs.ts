import { declarationFields } from "./sme-declaration";
import type { DatabaseSync } from "node:sqlite";
import { readQuotableFacts } from "../facts/quotable-facts";
import { readFactSheetFromDatabase } from "../facts/fact-sheet";
import { libraryPath } from "../library/library-location";
import {
  readFieldRows,
  type FieldRow,
} from "../template/template-field-sidecar";
import { conditionalFields } from "./conditional-fields";
import { clauseFields } from "./business-clauses";
import { personnelFields } from "./personnel";
import { performanceGroups } from "./performance-proofs";
import {
  loadCredentialLibrary,
  localToday,
  resolveCredentialField,
} from "./credential-resolver";
import { tenderBlocks } from "./tender-forms";

type Asset = { id: string; name: string };
const company = [
  {
    title: /单位授权书/u,
    slot: /单位授权书或负责人身份证/u,
    patterns: [/^法定代表人授权委托书$/u],
  },
  {
    title: /单位授权书/u,
    slot: /单位负责人、投标人代表的身份证/u,
    patterns: [
      /^法定代表人身份证人像面$/u,
      /^法定代表人身份证国徽面$/u,
      /^授权代表身份证人像面$/u,
      /^授权代表身份证国徽面$/u,
    ],
  },
  {
    title: /营业执照等证明文件/u,
    slot: /营业执照/u,
    patterns: [/^营业执照(?:副本)?$/u],
  },
  {
    title: /财务状况报告/u,
    slot: /财务报告|审计报告/u,
    patterns: [/^(?:\d{4}年度?)?财务审计报告$/u],
  },
  {
    title: /依法缴纳税收证明/u,
    slot: /纳税凭证|税收缴纳凭据/u,
    patterns: [/^(?:\d{4}年\d{1,2}月)?(?:纳税|完税)凭证$/u],
  },
  {
    title: /依法缴纳社会保障资金证明/u,
    slot: /社会保险缴纳凭据|社保缴纳凭证/u,
    patterns: [/^(?:\d{4}年\d{1,2}月)?社保缴纳凭证$/u],
  },
];
export function matchProofs(
  assets: Asset[],
  patterns: RegExp[],
  deadline?: number,
) {
  function withinPeriod(name: string) {
    if (!deadline) return true;
    const m = /^(\d{4})年(\d{1,2})月(?:纳税|完税|社保缴纳)凭证/u.exec(
      name.replace(/\s/gu, ""),
    );
    if (!m) return true;
    const month = Number(m[2]);
    const age = deadline - Number(m[1]) * 12 - month;
    return month >= 1 && month <= 12 && age >= 1 && age <= 6;
  }
  const matches = patterns.map((pattern) =>
    assets.filter(
      (a) =>
        /\.(png|jpe?g|gif|bmp)$/iu.test(a.name) &&
        withinPeriod(a.name) &&
        pattern.test(a.name.replace(/\.[^.]+$/u, "").replace(/\s/gu, "")),
    ),
  );
  return matches.every((m) => m.length === 1) ? matches.flat() : [];
}

// 两种导出共用一份编排。项目只保存本次快照的图片编号与标题。
export function businessExportFields(
  db: DatabaseSync,
  id: string,
  stale: Set<string>,
) {
  const rows = personnelFields(
    db,
    clauseFields(db, id, conditionalFields(db, id, readFieldRows(db, id))),
    stale,
  );
  return declarationFields(db, id, proofFields(db, id, stale, rows));
}
export function proofFields(
  db: DatabaseSync,
  id: string,
  stale: Set<string>,
  rows: FieldRow[],
  includeAppendices = true,
) {
  const blocks = tenderBlocks(db, id);
  if (!blocks.length) return rows;
  const dates = new Set(
    blocks.flatMap((b) =>
      [...b.text.matchAll(/投标截止时间[：:]\s*(\d{4})年(\d{1,2})月/gu)].map(
        (m) => Number(m[1]) * 12 + Number(m[2]),
      ),
    ),
  );
  const deadline =
    dates.size === 1 &&
    blocks.some((b) =>
      b.text.includes(
        "投标截止时间前六个月（不含投标截止时间的当月）中任一月份",
      ),
    )
      ? [...dates][0]
      : undefined;
  const chapters = db
    .prepare(
      "SELECT chapter_id,title FROM template_chapter WHERE template_id=? ORDER BY start_block",
    )
    .all(id);
  const library = loadCredentialLibrary(libraryPath());
  const sheet = readFactSheetFromDatabase(db);
  const facts =
    sheet.confirmedVersion === sheet.version && !sheet.needsReview
      ? readQuotableFacts(db, true)
      : [];
  const bidder = facts.filter((f) =>
    ["公司名称", "企业名称"].includes(f.label),
  );
  if (bidder.some((f) => f.value !== library.profile?.company_name))
    return rows;
  function chapter(pattern: RegExp) {
    const found = chapters.filter((c) => pattern.test(String(c.title)));
    if (found.length !== 1) return;
    const key = String(found[0].chapter_id);
    const fields = rows.filter((r) => r.chapter_id === key);
    if (fields.length && fields.every((r) => r.status === "na")) return;
    return {
      key,
      fields,
      title: String(found[0].title).replace(
        /^[一二三四五六七八九十、0-9-]+/u,
        "",
      ),
    };
  }
  function add(
    key: string,
    name: string,
    assets: Asset[],
    summary = "",
    warning = "",
    slot?: FieldRow,
  ) {
    const field: FieldRow = {
      ...slot,
      id: slot?.id ?? "proof-" + key + "-" + rows.length,
      chapter_id: key,
      name,
      signature: 0,
      required: 1,
      status: assets.length ? "filled" : "unresolved",
      kind: "attachment",
      value_source: "credential",
      value_json: assets.length
        ? JSON.stringify("【已附 " + assets.length + " 张图片】")
        : null,
      image_ids_json: JSON.stringify(assets.map((a) => a.id)),
      proof_labels: JSON.stringify(
        assets.map((a) => a.name.replace(/\.[^.]+$/u, "")),
      ),
      proof_summary: summary,
      proof_warning: warning,
      unresolved_reason: warning || null,
    };
    if (slot) rows[rows.indexOf(slot)] = field;
    else if (includeAppendices) rows.push(field);
  }
  for (const rule of company) {
    const target = chapter(rule.title);
    if (!target) continue;
    const slots = target.fields.filter(
      (r) => r.kind === "attachment" && rule.slot.test(String(r.name)),
    );
    const slot = slots[0];
    if (
      slots.length > 1 ||
      (slot &&
        (slot.status === "na" ||
          slot.status === "stale" ||
          slot.value_source === "user" ||
          stale.has(String(slot.id))))
    )
      continue;
    if (!slot && !includeAppendices) continue;
    if (rule.title.test("单位授权书")) {
      const agents = facts.filter((f) => f.label === "授权代表");
      const agent =
        agents.length === 1
          ? agents[0].value.split(/[（(]/u)[0].trim()
          : undefined;
      const legal = library.profile?.legal_representative;
      if (
        !agent ||
        !legal ||
        agent === legal ||
        target.fields.some(
          (r) =>
            r.value_json &&
            ((/^单位负责人(?:全名)?$/u.test(String(r.name)) &&
              r.value_json !== JSON.stringify(legal)) ||
              (/^投标人代表(?:全名)?$/u.test(String(r.name)) &&
                r.value_json !== JSON.stringify(agent))),
        )
      )
        continue;
    }
    let assets = matchProofs(library.assets, rule.patterns, deadline);
    if (rule.title.test("营业执照等证明文件")) {
      const linked = resolveCredentialField(
        "营业执照复印件",
        "attachment",
        library,
        localToday(),
      );
      if (linked.kind === "unresolved") {
        add(target.key, "营业执照", [], "", linked.reason, slot);
        continue;
      }
      if (linked.kind === "fill")
        assets = linked.imageIds.map((id) =>
          library.assets.find((a) => a.id === id)!,
        );
    }
    add(
      target.key,
      String(slot?.name ?? target.title),
      assets,
      "",
      assets.length ? "" : "缺少唯一匹配的图片",
      slot,
    );
  }
  if (!includeAppendices) return rows;
  const other = chapter(/投标人提交的其他资料/u);
  if (
    !other ||
    other.fields.some(
      (r) =>
        r.kind === "attachment" &&
        (r.status === "na" ||
          r.value_source === "user" ||
          stale.has(String(r.id))),
    )
  )
    return rows;
  // 待核对的证明名称仅用于定位原图，不能把证书内容写成已核验结论。
  if (
    sheet.confirmedVersion === sheet.version &&
    !sheet.needsReview &&
    /投标人提交的其他资料/u.test(other.title)
  ) {
    const selected = sheet.groups.filter((g) => g.title === "证明材料");
    const proofs: Asset[] = [];
    const missing: string[] = [];
    for (const f of sheet.items) {
      if (
        f.status !== "confirmed" ||
        f.valueStrategy !== "inherit" ||
        !selected.some((g) => g.id === f.groupId)
      )
        continue;
      const pair = /^(发明专利|软件著作权|专利证书|检测报告)\s*·\s*(.+)$/u.exec(
        f.label,
      );
      if (!pair) continue;
      const type = pair[1],
        title = pair[2].replace(/\s/gu, "").replace(/（发明专利）$/u, "");
      const prefix =
        type === "发明专利"
          ? "发明专利证书"
          : type === "软件著作权"
            ? "软著证书"
            : type;
      const expected =
        prefix +
        "-" +
        (type === "检测报告" ? title.split("检测报告")[0] : title);
      const linked = resolveCredentialField(
        title + "复印件",
        "attachment",
        library,
        localToday(),
      );
      const hits =
        linked.kind === "fill"
          ? linked.imageIds.map((id) =>
              library.assets.find((a) => a.id === id)!,
            )
          : library.assets.filter(
              (a) =>
                /\.(?:png|jpe?g|gif|bmp)$/iu.test(a.name) &&
                a.name.replace(/\.[^.]+$/u, "").replace(/\s/gu, "") ===
                  expected,
            );
      if (
        linked.kind === "unresolved" ||
        !hits.length ||
        (linked.kind === "none" && hits.length !== 1)
      )
        missing.push(title);
      else proofs.push(...hits);
    }
    if (proofs.length || missing.length)
      add(
        other.key,
        "产品资质及检测报告",
        [...new Set(proofs)],
        "",
        missing.length ? "未唯一匹配：" + missing.join("、") : "",
      );
  }
  if (blocks.some((b) => /机动车登记证书|机动车辆租赁合同/u.test(b.text))) {
    const registrations = vehicleProofs(facts, library.assets);
    if (registrations.length) add(other.key, "保障车辆证明", registrations);
  }
  const scoring = blocks
    .filter((b) => b.rows && b.text.includes("同类业绩"))
    .map((b) => b.text)
    .join("\n");
  if (scoring) {
    const groups = performanceGroups(
      facts,
      library,
      scoring.includes("满意度") && scoring.includes("公告及网址"),
    );
    for (const [i, g] of groups.entries())
      add(
        other.key,
        "同类业绩 " + (i + 1) + " · " + g.name,
        g.assets,
        g.summary,
        g.warning,
      );
  }
  return rows;
}

export function vehicleProofs(
  facts: ReturnType<typeof readQuotableFacts>,
  assets: Asset[],
) {
  const vehicles = facts.filter((f) => f.groupTitle === "保障车辆");
  const plates = vehicles.map((f) => f.label.split(" · ")[1]);
  return vehicles.flatMap((f, i) => {
    const plate = plates[i];
    if (
      !plate ||
      !f.value.includes(plate) ||
      plates.filter((p) => p === plate).length !== 1
    )
      return [];
    const own = /本公司自有|本单位自有|我方自有/u.test(f.value);
    const lease = /租赁|租用/u.test(f.value);
    if (own === lease || /非自有|待核|不确定/u.test(f.value)) return [];
    const title = (own ? "机动车登记证书-" : "机动车辆租赁合同-") + plate;
    const found = assets.filter(
      (a) =>
        a.name.replace(/\.(png|jpe?g|bmp|gif)$/iu, "") === title &&
        a.name !== title,
    );
    return found.length === 1 ? found : [];
  });
}
