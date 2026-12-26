import type { DatabaseSync } from "node:sqlite";
import { factNeedsVerification, pendingMarker } from "@chengtou/contracts";
import { readFactSheetFromDatabase } from "../facts/fact-sheet";
import type { FieldRow } from "../template/template-field-sidecar";
import {
  confirmedPurchaser,
  readTenderAuthorities,
} from "./business-authorities";
import { tenderKindFromDatabase } from "../analysis/tender-kind";
import { singleLot, tenderBlocks } from "./tender-forms";

export const smeHeading = "中小企业声明函（工程、服务）";

/** 施工无采购包时用项目名称和建筑业，避免声明函落到采购包待复核。 */
export function smeLotIdentity(input: {
  construction: boolean;
  lotName?: string;
  lotIndustry?: string;
  factName: string;
  declaredIndustry: string;
  projectName: string;
}): { name: string; industry: string; industryConflict: boolean } {
  const name =
    input.lotName?.trim() ||
    input.factName.trim() ||
    (input.construction ? input.projectName.trim() : "");
  const lotIndustry = input.lotIndustry?.trim() ?? "";
  const declared = input.declaredIndustry.trim();
  const industryConflict = Boolean(
    lotIndustry && declared && lotIndustry !== declared,
  );
  const industry = industryConflict
    ? ""
    : lotIndustry || declared || (input.construction ? "建筑业" : "");
  return { name, industry, industryConflict };
}
export function annualValue(
  raw: string,
  year: number | undefined,
  people = false,
) {
  const text = raw.replace(/\s/gu, "");
  const value =
    /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(万元|元|人)(?:[（(](.*)[）)])?$/u.exec(
      text,
    );
  if (!value || people !== (value[3] === "人") || (people && value[2])) return;
  const date = value[4] ?? "";
  if (!year || !new RegExp("^" + year + "年(?:度|末)?$", "u").test(date))
    return;
  const number = value[1].replaceAll(",", "") + (value[2] ?? "");
  if (value[3] !== "元") return number;
  const [whole, fraction = ""] = number.split(".");
  return (
    whole.padStart(5, "0").slice(0, -4) +
    "." +
    whole.padStart(4, "0").slice(-4) +
    fraction
  )
    .replace(/0+$/u, "")
    .replace(/\.$/u, "");
}
export function declarationFields(
  db: DatabaseSync,
  id: string,
  rows: FieldRow[],
) {
  const blocks = tenderBlocks(db, id);
  const lot = singleLot(blocks);
  const construction = tenderKindFromDatabase(db) === "construction";
  if (
    !construction &&
    (!lot?.name?.endsWith("服务") ||
      !blocks.some((b) => b.text.trim() === smeHeading))
  )
    return rows;
  const sheet = readFactSheetFromDatabase(db);
  const facts =
    sheet.confirmedVersion === sheet.version && !sheet.needsReview
      ? sheet.items.filter(
          (f) =>
            f.status === "confirmed" &&
            f.valueStrategy === "inherit" &&
            !factNeedsVerification(f) &&
            f.value &&
            !pendingMarker.test(f.value),
        )
      : [];
  const get = (...labels: string[]) => {
    const items = facts.filter((f) => labels.includes(f.label));
    return items.length === 1 ? (items[0].value?.trim() ?? "") : "";
  };
  const years = new Set(
    blocks.flatMap((b) =>
      [...b.text.matchAll(/投标截止时间[：:]\s*(\d{4})年/gu)].map(
        (m) => Number(m[1]) - 1,
      ),
    ),
  );
  const year = years.size === 1 ? [...years][0] : undefined;
  const cls = /^(小型企业|微型企业|中型企业|大型企业)(?:$|[：:（(])/u.exec(
    get("划型结论", "企业规模", "企业划型"),
  )?.[1];
  if (cls === "大型企业") return rows;
  const issue = (label: string) => "【待复核：" + label + "】";
  const annual = (label: string) =>
    annualValue(get(label), year, label === "从业人员") ??
    issue((year ?? "上一") + "年" + label);
  const tender = new Set(
    readTenderAuthorities(db)
      .filter((f) => f.label === "项目名称")
      .map((f) => f.value.trim().replace(/。$/u, "")),
  );
  const ident = smeLotIdentity({
    construction,
    lotName: lot?.name,
    lotIndustry: lot?.industry,
    factName: get("标的名称"),
    declaredIndustry: get("采购标的所属行业").split(/[（(]/u)[0].trim(),
    projectName: tender.size === 1 ? [...tender][0] : "",
  });
  const values = {
    buyer: confirmedPurchaser(db)?.value || issue("采购人"),
    project: tender.size === 1 ? [...tender][0] : issue("项目名称"),
    name: ident.name || issue("标的名称"),
    industry: ident.industryConflict
      ? issue("行业与招标文件不一致")
      : ident.industry || issue("所属行业"),
    company: get("公司名称", "企业名称") || issue("承接企业"),
    people: annual("从业人员"),
    income: annual("营业收入"),
    assets: annual("资产总额"),
    size: cls || issue("企业划型"),
  };
  const extra: FieldRow[] = [];
  for (const c of db
    .prepare(
      "SELECT chapter_id,title FROM template_chapter WHERE template_id=? ORDER BY start_block",
    )
    .all(id)) {
    const title = String(c.title);
    if (!/中小企业声明函|小型、微型企业产品等价格扣除证明材料/u.test(title))
      continue;
    if (cls === "中型企业" && title.includes("价格扣除")) continue;
    const own = rows.filter((r) => r.chapter_id === c.chapter_id);
    if (own.length && own.every((r) => r.status === "na")) continue;
    if (
      own.some(
        (r) =>
          String(r.context).includes("承建（承接）企业为") ||
          String(r.context).includes("参加（单位名称）的（项目名称）"),
      )
    )
      continue;
    extra.push({
      id: "sme-" + c.chapter_id,
      chapter_id: String(c.chapter_id),
      name: construction ? "中小企业声明函" : "服务类中小企业声明函",
      kind: "text",
      required: 1,
      signature: 0,
      status: "filled",
      sme_values: JSON.stringify(values),
      value_json: JSON.stringify(Object.values(values).join(" · ")),
    });
  }
  return rows.concat(extra);
}

export function declarationEdits(intro: string, detail: string, raw: string) {
  const v = JSON.parse(raw) as Record<string, string>;
  if (
    !intro.includes("参加（单位名称）的（项目名称）") ||
    !detail.startsWith("1.（标的名称）") ||
    !detail.includes("承建（承接）企业为（企业名称）")
  )
    return;
  const edits: [number, string, string][] = [];
  for (const [needle, value] of [
    ["（单位名称）", v.buyer],
    ["（项目名称）", v.project],
  ])
    edits.push([1, needle, value]);
  for (const [needle, value] of [
    ["（标的名称）", v.name],
    ["（采购文件中明确的所属行业）", v.industry],
    ["（企业名称）", v.company],
    ["从业人员人", v.people],
    ["营业收入为万元", v.income],
    ["资产总额为万元", v.assets],
    ["（中型企业、小型企业、微型企业）", v.size],
  ])
    edits.push([2, needle, value]);
  if (
    edits.some(
      ([i, needle]) => (i === 1 ? intro : detail).split(needle).length !== 2,
    )
  )
    return;
  return edits;
}
