import { paragraphSlots } from "./paragraph-slots";
import { fieldNameOf, fieldRole } from "./template-field-naming";
import type {
  SourceBlock,
  TemplateChapter,
  TemplateFieldKind,
  TemplateFillBy,
} from "@chengtou/contracts";

/** 扫描出来的候选字段；入库时才生成编号和版本。 */
export interface TemplateFieldCandidate {
  chapterId: string;
  name: string;
  subject: string;
  fillBy: TemplateFillBy;
  kind: TemplateFieldKind;
  signature: boolean;
  /** 原句，供审核时判断这个字段到底要填什么。 */
  context: string;
  /** 勾选/选择类字段的选项。 */
  options?: string[];
}

const LABELED = /^\s*([^：:]{1,20})[：:]\s*(.*)$/;
const PLACEHOLDER_ONLY = /^(?:[＿_]{2,}|[（(]\s*[)）])$/;
const CHECKBOX = /[□☐☑]/;
const PROJECT_LABEL = /项目名称|项目编号|标段|招标编号|采购编号/;
const PURCHASER_LABEL = /招标人|采购人|甲方|招标代理/;

function subjectOf(label: string): string {
  if (PROJECT_LABEL.test(label)) return "项目";
  if (PURCHASER_LABEL.test(label)) return "采购人";
  return "投标人";
}

export function isBlankValue(value: string): boolean {
  const text = value.trim();
  return text === "" || PLACEHOLDER_ONLY.test(text);
}

/** 合并标题行下方若有多列完整表头，按第二行定位字段。 */
function tableHeaderIndex(rows: string[][]) {
  const count = (row: string[]) => row.filter((value) => value.trim()).length;
  return rows.length > 2 &&
    rows[0].length < rows[1].length &&
    count(rows[0]) <= 1 &&
    count(rows[1]) >= 2 &&
    count(rows[1]) === rows[1].length
    ? 1
    : 0;
}

/**
 * 表格空单元格的位置原句：含整行表头、列名与数据行号，
 * 避免同一行多个空列共用同一指纹导致重扫/回填串位。
 */
export function tableCellContext(
  header: string[],
  columnName: string,
  dataRow: number,
): string {
  return `${header.join(" | ")} · ${columnName}（第 ${dataRow} 行）`;
}

/**
 * 套打表「项目 / 内容」「项目内容 / 约定内容」按行名取字段，
 * 避免整列都叫「内容」而填不进计划工期、投标人名称。
 */
function tableSlotName(
  header: string[],
  cells: string[],
  column: number,
  columnName: string,
) {
  const value = /^(?:内容|约定内容|填写内容)$/u.test(columnName);
  if (!value) return columnName;
  const label = header.findIndex((name) =>
    /^(?:项目|项目内容|条款名称)$/u.test(name.trim()),
  );
  const rowName = label >= 0 ? cells[label]?.trim() : "";
  return rowName && !isBlankValue(rowName) ? rowName : columnName;
}

/** 扫描与回填共用相同顺序，包括 XML 里受保护、无法写入的候选格。 */
export function tableFieldSlots(rows: string[][]) {
  const slots: {
    row: number;
    column: number;
    name: string;
    context: string;
    amountLabel?: string;
  }[] = [];
  if (rows.length < 2) return slots;
  const headerIndex = tableHeaderIndex(rows);
  const header = rows[headerIndex];
  rows.forEach((cells, row) => {
    if (row <= headerIndex) return;
    cells.forEach((text, column) => {
      const name = header[column]?.trim();
      if (!name || CHECKBOX.test(name)) return;
      // 单项开标一览表常把大、小写总价放在同一格。多行分项不能套用总价。
      if (
        rows.length === headerIndex + 2 &&
        name === "投标总价" &&
        text.replace(/\s/g, "") === "（大写金额）：（小写金额）："
      ) {
        for (const kind of ["大写", "小写"]) {
          const field = name + "（" + kind + "）";
          slots.push({
            row,
            column,
            name: field,
            amountLabel: "（" + kind + "金额）：",
            context: tableCellContext(header, field, row - headerIndex),
          });
        }
        return;
      }
      if (!isBlankValue(text)) return;
      slots.push({
        row,
        column,
        name: tableSlotName(header, cells, column, name),
        context: tableCellContext(
          header,
          tableSlotName(header, cells, column, name),
          row - headerIndex,
        ),
      });
    });
  });
  return slots;
}

/**
 * 按本地规则从底稿里找候选字段（M2-01-02 的非模型部分）。
 *
 * 识别段内提示、签署要求、`标签：` 后留空或只有占位符、表格表头下的空单元格、
 * 带勾选框的选项行。填什么值由后续分类与回填决定，这里只给出候选与出处。
 */
export function scanTemplateFields(
  blocks: SourceBlock[],
  chapters: Pick<TemplateChapter, "id" | "startBlock" | "endBlock">[],
): TemplateFieldCandidate[] {
  const candidates: TemplateFieldCandidate[] = [];
  const chapterAt = (ordinal: number) =>
    chapters.find(
      (chapter) => ordinal >= chapter.startBlock && ordinal < chapter.endBlock,
    )?.id ?? "";

  blocks.forEach((block, ordinal) => {
    const chapterId = chapterAt(ordinal);
    if (!chapterId) return;

    if (block.kind === "table") {
      for (const { name, context } of tableFieldSlots(block.rows ?? [])) {
        const role = fieldRole(name);
        candidates.push({
          chapterId,
          name: role.name,
          subject: subjectOf(role.name),
          fillBy: role.fillBy,
          // 人员表填写证书名称，证明图片按人附在表后。
          kind:
            name === "资质证书" &&
            context.includes(" | 姓名 | ") &&
            context.includes("拟在本项目中分担的任务")
              ? "text"
              : role.kind,
          signature: role.signature,
          context,
        });
      }
      return;
    }

    const text = block.text.trim();
    if (!text) return;

    if (/^\d+、请投标人.*填写/.test(text)) return;
    if (CHECKBOX.test(text)) {
      const options = text
        .split(CHECKBOX)
        .map((part) => part.trim())
        .filter(Boolean);
      if (options.length > 1)
        candidates.push({
          chapterId,
          name:
            fieldNameOf(text.replace(CHECKBOX, "")).slice(0, 20) || "勾选项",
          subject: subjectOf(text),
          fillBy: "ai",
          kind: "checkbox",
          signature: false,
          context: text,
          options,
        });
      return;
    }

    const attachmentLine =
      /^附(?:件)?[:：]\s*([^。；：:]{1,60}(?:复印件|扫描件|证明材料))[。]?$/u.exec(
        text,
      );
    if (attachmentLine) {
      candidates.push({
        chapterId,
        name: attachmentLine[1],
        subject: "投标人",
        signature: false,
        fillBy: "ai",
        kind: "attachment",
        context: text,
      });
      return;
    }
    const slots = paragraphSlots(text);
    if (slots.length) {
      for (const slot of slots) {
        const role = fieldRole(slot.name);
        const signature = slot.signature || role.signature;
        const name = slot.signature ? slot.name : role.name;
        candidates.push({
          name,
          context: slot.context,
          chapterId,
          signature,
          subject: subjectOf(name),
          fillBy: signature || name.startsWith("待识别·") ? "manual" : "ai",
          kind: signature ? "text" : role.kind,
        });
      }
      return;
    }
    const labeled = LABELED.exec(text);
    if (!labeled) return;
    const label = labeled[1].trim();
    const value = labeled[2];
    if (
      !isBlankValue(value) ||
      /^(?:[※★*]?注意(?:事项)?|说明|编制说明|附|提示|要求)$|^[一二三四五六七八九十]+、|^\d+[.．、]|^.{0,6}涉及|如下$/.test(
        label,
      )
    )
      return;
    const role = fieldRole(label);
    if (!role.name) return;
    candidates.push({
      chapterId,
      name: role.name,
      subject: subjectOf(label),
      // 签章位只能人工；其余先按「AI 出候选」记录，分类阶段再改。
      fillBy: role.fillBy,
      kind: role.kind,
      signature: role.signature,
      context: text,
    });
  });

  return candidates;
}
