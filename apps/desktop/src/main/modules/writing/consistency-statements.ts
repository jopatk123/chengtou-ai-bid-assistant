/**
 * 正文口径陈述的识别与比较（FR-WRT-08）。纯函数，不读库。
 * 只有「标签：值」式的显式陈述才参与核对，散文叙述不推断口径。
 */

export interface SubjectStatement {
  subject: string;
  value: string;
  /** 正文原句摘录：标签到值的原文，用于定位。 */
  excerpt: string;
}

/** 核对主体及正文中的同义标签；主体名与解析、事实的字段名一致。 */
export const consistencySubjects = [
  { subject: "项目名称", aliases: ["项目名称"] },
  { subject: "项目编号", aliases: ["项目编号", "招标编号", "采购编号"] },
  { subject: "采购方式", aliases: ["采购方式", "招标方式"] },
  { subject: "预算金额", aliases: ["预算金额", "预算控制价", "最高限价"] },
  {
    subject: "采购人",
    aliases: [
      "采购人名称",
      "采购人",
      "招标人名称",
      "招标人",
      "甲方名称",
      "甲方",
    ],
  },
  { subject: "联系人", aliases: ["项目联系人", "联系人"] },
  { subject: "联系电话", aliases: ["联系电话"] },
  { subject: "联系方式", aliases: ["联系方式"] },
  {
    subject: "服务期限",
    aliases: ["服务期限", "服务周期", "服务期", "工期", "计划工期", "总工期"],
  },
] as const;

const VALUE_LIMIT = 80;
const delimiters = /[。；;，：:\r\n]/u;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

const aliasSubjects = new Map<string, string>(
  consistencySubjects.flatMap(({ subject, aliases }) =>
    aliases.map((alias) => [alias, subject] as const),
  ),
);

const aliasPattern = [...aliasSubjects.keys()]
  .sort((left, right) => right.length - left.length)
  .map(escape)
  .join("|");

const gap = "[ \\t\\u3000]*";
const statementSource = `(${aliasPattern})${gap}[：:]${gap}([^。；;，：:\\r\\n]{1,${VALUE_LIMIT}})`;
const trailingAlias = new RegExp(`(?:${aliasPattern})${gap}$`, "u");
const pointer = /^(?:详见|参见|另见|见|同上|待定|暂无|略|无)/u;
const meaningful = /[\p{L}\p{N}]/u;

/** 值尾部残留的下一个标签不属于本陈述，交还给后续扫描。 */
function splitTrailingAlias(raw: string) {
  let body = raw;
  for (
    let trailing = trailingAlias.exec(body);
    trailing;
    trailing = trailingAlias.exec(body)
  )
    body = body.slice(0, trailing.index);
  return body;
}

/** 逐段找出全部口径陈述；值超长或只是指向别处时不算陈述。 */
export function findSubjectStatements(
  paragraphs: readonly string[],
): SubjectStatement[] {
  const statement = new RegExp(statementSource, "gu");
  const statements: SubjectStatement[] = [];
  for (const paragraph of paragraphs) {
    statement.lastIndex = 0;
    for (
      let match = statement.exec(paragraph);
      match;
      match = statement.exec(paragraph)
    ) {
      const [whole, alias, raw] = match;
      const after = paragraph[match.index + whole.length];
      const head = whole.slice(0, whole.length - raw.length);
      const body = splitTrailingAlias(raw);
      statement.lastIndex = match.index + head.length + body.length;
      if (after !== undefined && !delimiters.test(after)) continue;
      const value = body.trim().replace(/[、\s]+$/u, "");
      if (!value || !meaningful.test(value) || pointer.test(value)) continue;
      statements.push({
        subject: aliasSubjects.get(alias)!,
        value,
        excerpt: (head + value).trim(),
      });
    }
  }
  return statements;
}

/** 比较前去掉空白、引号和括号，并统一大小写。 */
export function normalizeStatementValue(value: string) {
  return value
    .replace(/[\s「」『』“”‘’"'《》〈〉【】〔〕（）()]+/gu, "")
    .toLowerCase();
}

const digits = (value: string) => value.replace(/\D+/gu, "");

/** 台账口径在标点处断开后的各段，用于容忍正文摘录在分隔符处截断。 */
const segments = (value: string) =>
  value
    .split(/[。；;，：:\r\n]/u)
    .map(normalizeStatementValue)
    .filter(Boolean);

/**
 * 两个表述是否同一口径：数字序列必须完全相同，其余部分允许一方包含另一方，
 * 以容忍「（重新招标）」「整」一类的前后缀补充；正文摘录只写到分隔符时，
 * 与台账对应段一致即视为同一口径。
 */
export function isConsistentStatement(
  expected: string,
  found: string,
): boolean {
  const left = normalizeStatementValue(expected);
  const right = normalizeStatementValue(found);
  if (!left || !right) return true;
  if (left === right) return true;
  if (segments(expected).includes(right)) return true;
  if (digits(left) !== digits(right)) return false;
  return left.includes(right) || right.includes(left);
}
