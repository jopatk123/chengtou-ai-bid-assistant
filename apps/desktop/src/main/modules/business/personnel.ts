import type { DatabaseSync } from "node:sqlite";
import {
  hasFactValue,
  factNeedsVerification,
  type FactSheet,
} from "@chengtou/contracts";
import { readFactSheetFromDatabase } from "../facts/fact-sheet";
import { libraryPath } from "../library/library-location";
import { tableCellContext } from "../template/template-scan";
import type { FieldRow } from "../template/template-field-sidecar";
import { loadCredentialLibrary } from "./credential-resolver";

type Asset = { id: string; name: string };
const serviceColumns = [
  "序号",
  "姓名",
  "性别",
  "专业",
  "工作经历（含年限）",
  "资质证书",
  "拟在本项目中分担的任务",
];
const constructionColumns = [
  "序号",
  "姓名",
  "职务",
  "职称",
  "专业",
  "执业资格",
  "承担工作",
];
const columns = serviceColumns;
const header = columns.join(" | ");
const constructionHeader = constructionColumns.join(" | ");

export function personnelRows(sheet: FactSheet) {
  const people: {
    cells: string[];
    dependencies: { type: "fact"; id: string; version: number }[];
  }[] = [];
  const ref = ({ id, version }: FactSheet["items"][number]) => ({
    type: "fact" as const,
    id,
    version,
  });
  if (sheet.confirmedVersion !== sheet.version || sheet.needsReview)
    return people;
  for (const group of sheet.groups) {
    if (!["项目服务团队", "人员配置", "项目管理机构"].includes(group.title))
      continue;
    const items = sheet.items.filter(
      (item) =>
        item.groupId === group.id &&
        item.status === "confirmed" &&
        !factNeedsVerification(item) &&
        item.valueStrategy === "inherit" &&
        hasFactValue(item.value),
    );
    for (const item of items) {
      const value = item.value!.trim();
      const pair = item.label.split(/\s*·\s*/u).map((part) => part.trim());
      if (pair.length === 2 && pair[0]) {
        const cells = value
          .split("，")
          .map((v) => v.trim())
          .filter(Boolean);
        const name = personDisplayName(cells[0] ?? "");
        if (name && name === personDisplayName(pair[1])) {
          const gendered = /^(男|女)$/u.test(cells[1] ?? "");
          const role = pair[0];
          const major = gendered ? (cells[2] ?? "") : (cells[1] ?? "");
          const details = cells.slice(gendered ? 3 : 2);
          // 有性别的服务团队记录沿用「经历，证书」列序，施工简写可直接从证书开始。
          const hasExperience =
            gendered ||
            /^(?:工作(?:年限)?[：:]?)?\d+(?:\.\d+)?(?:\s*年(?:以上)?)?$/u.test(
              details[0] ?? "",
            );
          const years = hasExperience ? (details[0] ?? "") : "";
          const certs = details
            .slice(hasExperience ? 1 : 0)
            .join(gendered ? "，" : "、");
          people.push({
            cells:
              group.title === "项目管理机构"
                ? [name, role, "", major, stripFictionalNotes(certs), role]
                : [
                    name,
                    gendered ? cells[1] : "",
                    major,
                    years,
                    stripFictionalNotes(certs),
                    role,
                  ],
            dependencies: [ref(item)],
          });
        }
      } else if (item.label.endsWith("姓名")) {
        const role = item.label.slice(0, -2);
        if (!role) continue;
        const get = (label: string) =>
          items.find((i) => i.label === role + label)?.value?.trim() ?? "";
        const years = get("工作年限");
        const name = personDisplayName(value);
        const serviceCells = [
          name,
          get("性别"),
          get("专业"),
          /^\d+$/u.test(years) ? years + " 年" : years,
          stripFictionalNotes(get("证书")),
          role,
        ];
        people.push({
          cells:
            group.title === "项目管理机构"
              ? [
                  name,
                  role,
                  "",
                  get("专业"),
                  stripFictionalNotes(get("证书")),
                  role,
                ]
              : serviceCells,
          dependencies: items
            .filter((i) =>
              ["姓名", "性别", "工作年限", "专业", "证书"].some(
                (k) => i.label === role + k,
              ),
            )
            .map(ref),
        });
      }
    }
  }
  return people;
}

function personDisplayName(value: string) {
  return value
    .replace(/（虚构人物）/gu, "")
    .replace(/\(虚构人物\)/gu, "")
    .trim();
}

function stripFictionalNotes(value: string) {
  return value
    .replace(/（虚构证书[^）]*）/gu, "")
    .replace(/（虚构）/gu, "")
    .replace(/、{2,}/gu, "、")
    .replace(/^、|、$/gu, "")
    .trim();
}

function personnelKey(cells: string[]) {
  const name = cells[0] ?? "";
  const role = cells[5] || cells[1] || "";
  return name + "\0" + role;
}

export function uniquePersonnel(
  people: ReturnType<typeof personnelRows>,
): ReturnType<typeof personnelRows> {
  const byKey = new Map<string, (typeof people)[number]>();
  for (const person of people) {
    const name = person.cells[0];
    if (!name) continue;
    const key = personnelKey(person.cells);
    const current = byKey.get(key);
    if (
      !current ||
      person.cells.filter(Boolean).length > current.cells.filter(Boolean).length
    )
      byKey.set(key, person);
  }
  return [...byKey.values()];
}

function constructionCells(cells: string[]): string[] {
  if (!/^(男|女)?$/u.test(cells[1] ?? "")) return cells;
  const role = cells[5] ?? "";
  return [cells[0], role, "", cells[2] ?? "", cells[4] ?? "", role];
}

const proofKinds = [
  "身份证人像面",
  "身份证国徽面",
  "劳动合同",
  "社保信息",
  "证书",
  "职称证书",
  "特种作业操作证",
];
export function personnelProofs(name: string, assets: Asset[]) {
  const proofs = assets.flatMap((asset) => {
    if (
      !asset.name.startsWith(name + "-") ||
      !/\.(?:png|jpe?g|gif|bmp)$/iu.test(asset.name)
    )
      return [];
    const caption = asset.name.slice(name.length + 1).replace(/\.[^.]+$/u, "");
    const rank = proofKinds.indexOf(caption.split("-")[0]);
    return rank < 0 ? [] : [{ ...asset, caption, rank }];
  });
  return proofs.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.caption.localeCompare(b.caption, "zh-CN") ||
      a.id.localeCompare(b.id),
  );
}

function personnelPlan(
  db: DatabaseSync,
  fields: FieldRow[],
  stale: Set<string>,
) {
  const usedHeader = fields.some((f) =>
    String(f.context).startsWith(constructionHeader + " · "),
  )
    ? constructionHeader
    : header;
  const usedColumns =
    usedHeader === constructionHeader ? constructionColumns : columns;
  const slots = fields.filter((f) =>
    String(f.context).startsWith(usedHeader + " · "),
  );
  if (
    !slots.length ||
    slots.length % 6 ||
    slots.some(
      (f) => stale.has(String(f.id)) || f.status === "na" || f.signature,
    )
  )
    return;
  const people = uniquePersonnel(
    personnelRows(readFactSheetFromDatabase(db)),
  ).map((person) =>
    usedHeader === constructionHeader
      ? { ...person, cells: constructionCells(person.cells) }
      : person,
  );
  if (!people.length) return;
  const context = (i: number, j: number) =>
    tableCellContext(usedColumns, usedColumns[j + 1], i + 1);
  // 避免多表串位、重排已选人员，或把人工填写的属性转给另一人。
  for (const [k, slot] of slots.entries()) {
    const i = Math.floor(k / 6);
    if (
      slot.context !== context(i, k % 6) ||
      slot.chapter_id !== slots[0].chapter_id
    )
      return;
    if (!people[i]) {
      if (slot.value_json) return;
      continue;
    }
    if (
      k % 6 === 0 &&
      slot.value_json &&
      slot.value_json !== JSON.stringify(people[i].cells[0])
    )
      return;
    if (slot.value_source === "user" && !slots[i * 6].value_json) return;
  }
  return { people, slots: slots.slice(0, people.length * 6), context };
}

export function personnelAuthorities(
  db: DatabaseSync,
  fields: FieldRow[],
  stale: Set<string>,
) {
  const plan = personnelPlan(db, fields, stale);
  return new Map(
    plan?.slots.map((slot, k) => {
      const person = plan.people[Math.floor(k / 6)];
      return [
        String(slot.id),
        {
          value: person.cells[k % 6] ?? "",
          dependencies: person.dependencies,
        },
      ] as const;
    }),
  );
}

// 仅为导出生成派生字段，复用原有的图片冻结、缺图检查和历史重导流程。
export function personnelFields(
  db: DatabaseSync,
  fields: FieldRow[],
  stale: Set<string>,
) {
  const plan = personnelPlan(db, fields, stale);
  if (!plan) return fields;
  const { people, slots, context } = plan;
  const assets = loadCredentialLibrary(libraryPath()).assets;
  const result = fields.slice();
  for (const [i, { cells: person }] of people.entries()) {
    for (const [j, value] of person.entries()) {
      const slot = slots[i * 6 + j];
      const base = slot ?? slots[j];
      const field: FieldRow = {
        ...base,
        id: slot?.id ?? "person-" + i + "-" + j,
        context: context(i, j),
        ...(slot?.value_source === "user" || (slot && !value)
          ? {}
          : {
              kind: "text",
              image_ids_json: null,
              status: value ? "filled" : "pending",
              value_json: value ? JSON.stringify(value) : null,
              value_source: "fact",
            }),
      };
      if (slot) result[result.indexOf(slot)] = field;
      else result.push(field);
    }
    const proofs = personnelProofs(person[0], assets);
    const title = person[0] + "（" + person[5] + "）";
    result.push({
      id: "person-proof-" + i,
      chapter_id: slots[0].chapter_id,
      kind: "attachment",
      name: title,
      status: proofs.length ? "filled" : "pending",
      signature: 0,
      required: proofs.length ? 1 : 0,
      value_json: JSON.stringify(title),
      image_ids_json: JSON.stringify(proofs.map((p) => p.id)),
      person_layout: "after-signature",
      person_proofs: JSON.stringify(proofs.map((p) => p.caption)),
      person_summary: proofs.length
        ? proofs.length + " 张 · " + proofs.map((p) => p.caption).join("、")
        : "未匹配图片",
      context: "person-proof-" + i,
    });
  }
  return result;
}

// 只复制简单表格末尾的省略号行，序号之外的所有格必须为空。
export function expandPersonnelTable(
  xml: string,
  rows: string[][],
  count: number,
) {
  const tableHeader = rows[0]?.join(" | ");
  const width =
    tableHeader === header
      ? columns.length
      : tableHeader === constructionHeader
        ? constructionColumns.length
        : 0;
  if (
    !width ||
    !/^(?:…+|\.{3,})$/u.test(rows.at(-1)?.[0] ?? "") ||
    rows
      .slice(1)
      .some((r) => r.length !== width || r.slice(1).some((v) => v.trim()))
  )
    return;
  if (count < rows.length - 1) return xml;
  const trs = [...xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gu)];
  const last = trs.at(-1);
  if (
    !last ||
    trs.length !== rows.length ||
    /<w:(?:vMerge|gridSpan|drawing|bookmarkStart|sdt|fldChar)\b/u.test(last[0])
  )
    return;
  const mark = /<w:t(?:\s[^>]*)?>\s*(?:…+|\.{3,})\s*<\/w:t>/u;
  if (!mark.test(last[0])) return;
  const template = last[0].replace(/\s+w14:(?:paraId|textId)="[^"]+"/gu, "");
  const extra = Array.from({ length: count - rows.length + 2 }, (_, i) =>
    template.replace(mark, "<w:t>" + (rows.length - 1 + i) + "</w:t>"),
  );
  return (
    xml.slice(0, last.index) +
    extra.join("") +
    xml.slice(last.index + last[0].length)
  );
}
