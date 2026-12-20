import type { FieldRow } from "../template/template-field-sidecar";
import { businessHeader, isClause } from "./business-clauses";

function text(row: FieldRow | undefined) {
  if (row?.status === "na") return "不适用（" + String(row.na_reason) + "）";
  if (row?.status !== "filled" || !row.value_json) return "【待填写】";
  return String(JSON.parse(String(row.value_json)));
}

export function businessResponseXml(
  xml: string,
  table: string[][],
  fields: FieldRow[],
  run: (s: string) => string,
) {
  const answers = fields.filter((f) => String(f.id).startsWith("biz-answer-"));
  if (
    !answers.length ||
    table[0]?.join(" | ") !== businessHeader ||
    !table
      .slice(1)
      .every(
        ([a, b, ...rest]) =>
          ["*", "", "…"].includes(a ?? "") &&
          ["*-1", "", "…"].includes(b) &&
          rest.every((v) => !v?.trim()),
      )
  )
    return;
  const trs = [...xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gu)];
  if (
    trs.length !== table.length ||
    !trs[1] ||
    /<w:(?:bookmarkStart|drawing|sdt|fldChar|ins|del|hyperlink)\b/u.test(xml)
  )
    return;
  const cells = [...trs[1][0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gu)];
  if (cells.length !== 5) return;
  const body = answers
    .map((row) => {
      const deviation = fields.find(
        (f) =>
          f.form_index === row.form_index &&
          String(f.id).startsWith("biz-deviation-"),
      );
      const values = [
        String(row.form_lot),
        String(row.form_item || "【待填写】"),
        String(row.name).replace(/^实质性响应\d+ /u, "") +
          " " +
          row.instruction,
        text(row),
        text(deviation),
      ];
      const tds = cells.map(([cell], j) => {
        const props =
          cell.match(/<w:tcPr\b[^>]*>[\s\S]*?<\/w:tcPr>/u)?.[0] ?? "";
        return (
          "<w:tc>" +
          props.replace(/<w:vMerge\b[^>]*\/>/gu, "") +
          "<w:p>" +
          run(values[j]) +
          "</w:p></w:tc>"
        );
      });
      return "<w:tr>" + tds.join("") + "</w:tr>";
    })
    .join("");
  // 旧归档沿用原生成方式，避免重建时改变已核验的字节。
  const repeat = answers[0].form_layout === "repeat-header-v1";
  let header = trs[0][0];
  if (repeat && !header.includes("<w:tblHeader")) {
    const prop = "<w:tblHeader/>";
    header = header.replace(/<w:trPr\s*\/>/u, "<w:trPr></w:trPr>");
    header = header.includes("</w:trPr>")
      ? header.replace("</w:trPr>", prop + "</w:trPr>")
      : header.replace(/<w:tc\b/u, "<w:trPr>" + prop + "</w:trPr><w:tc");
  }
  return {
    offset: trs[repeat ? 0 : 1].index,
    end: trs.at(-1)!.index + trs.at(-1)![0].length,
    body: repeat ? header + body : body,
  };
}

export function letterXml(fields: FieldRow[], run: (s: string) => string) {
  const letter = fields.find((f) => String(f.id).startsWith("biz-letter-"));
  if (!letter || letter.status === "na") return "";
  const unique = (name: string) => {
    const values = new Set(
      fields
        .filter(
          (f) =>
            f.name === name &&
            f.status === "filled" &&
            !f.signature &&
            !isClause(f),
        )
        .map(text),
    );
    return values.size === 1 ? [...values][0] : "【待填写】";
  };
  const lines = [
    "设备、平台及网络运维专项承诺函",
    "致：" + unique("致"),
    "项目编号：" + unique("项目编号"),
    text(letter),
    "投标人：" + unique("投标人名称") + "（盖章）",
    "日期：     年    月    日",
  ];
  return lines
    .map(
      (line, i) =>
        "<w:p>" +
        (i === 0
          ? '<w:pPr><w:pageBreakBefore/><w:jc w:val="center"/></w:pPr>'
          : "") +
        run(line) +
        "</w:p>",
    )
    .join("");
}
